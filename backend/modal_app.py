import modal
import os
MODEL_NAME = "cardiffnlp/twitter-xlm-roberta-base-sentiment-multilingual"
ONNX_DIR = "/model_cache/onnx_int8"

BUILD_ONNX_SCRIPT = f"""
import os, torch
from pathlib import Path
from transformers import AutoTokenizer, AutoModelForSequenceClassification
from onnxruntime.quantization import quantize_dynamic, QuantType

out_dir = Path("{ONNX_DIR}")
out_dir.mkdir(parents=True, exist_ok=True)
fp32_path = out_dir / "model_fp32.onnx"
int8_path = out_dir / "model_int8.onnx"

tok = AutoTokenizer.from_pretrained("{MODEL_NAME}")
model = AutoModelForSequenceClassification.from_pretrained("{MODEL_NAME}")

# Reorder CardiffNLP [0:Neg, 1:Neu, 2:Pos] -> [0:Neu, 1:Pos, 2:Neg] BEFORE export
with torch.no_grad():
    reorder = [1, 2, 0]
    model.classifier.out_proj.weight.copy_(model.classifier.out_proj.weight[reorder])
    model.classifier.out_proj.bias.copy_(model.classifier.out_proj.bias[reorder])
model.eval()
tok.save_pretrained(out_dir)

dummy = tok(["sample comment"], return_tensors="pt", padding=True, truncation=True, max_length=96)
torch.onnx.export(
    model,
    (dummy["input_ids"], dummy["attention_mask"]),
    str(fp32_path),
    input_names=["input_ids", "attention_mask"],
    output_names=["logits"],
    dynamic_axes={{
        "input_ids": {{0: "batch", 1: "seq"}},
        "attention_mask": {{0: "batch", 1: "seq"}},
        "logits": {{0: "batch"}},
    }},
    opset_version=17,
)

quantize_dynamic(str(fp32_path), str(int8_path), weight_type=QuantType.QInt8)
os.remove(fp32_path)
print("ONNX INT8 model ready:", int8_path)
"""
image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "fastapi[standard]",
        "torch",
        "transformers",
        "onnx",
        "onnxruntime",
        "sentencepiece",
        "protobuf",
        "numpy",
        "requests",
    )
    .env({"HF_HOME": "/model_cache"})
    .run_commands(
        f'python -c "from transformers import AutoTokenizer, AutoModelForSequenceClassification; '
        f'AutoTokenizer.from_pretrained(\'{MODEL_NAME}\'); '
        f'AutoModelForSequenceClassification.from_pretrained(\'{MODEL_NAME}\')"'
    )
    .env({
        "OMP_NUM_THREADS": "4",
        "ONNX_MODEL_DIR": ONNX_DIR,
        "MKL_NUM_THREADS": "4",
        "TORCH_THREADS": "4",
    })
    .run_commands(f"python -c '{BUILD_ONNX_SCRIPT}'")
    .add_local_python_source("core")
)

video_image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "fastapi[standard]",
        "requests",
        "youtube-transcript-api",
        "cachetools",
        "python-dotenv",
    )
    .add_local_python_source("video_core", "video_server")
)

app = modal.App("commentlens-api")

@app.function(secrets=[modal.Secret.from_name("commentlens-secrets")]) 
def some_function():
    os.getenv("YOUTUBE_API_KEY")

@app.function(secrets=[modal.Secret.from_name ("commentlens-video-secrets")])                                                                             
def some_function():                                                                                                                                     
    os.getenv("GEMINI_API_KEY")                                                                                                                          
    os.getenv("OPENROUTER_API_KEY")                                                                                                                      
    os.getenv("XAI_API_KEY")                                                                                                                             
    os.getenv("GROQ_API_KEY")                                                                                                                            
    os.getenv("COHERE_API_KEY")  

@app.function(
    image=video_image,
    cpu=0.5,
    memory=512,
    secrets=[modal.Secret.from_name("commentlens-video-secrets")],
    scaledown_window=120,
    max_containers=2,
)
@modal.asgi_app()
def video_api():
    from video_server import app as fastapi_app
    return fastapi_app

@app.cls(
    image=image,
    cpu=4.0,
    memory=4096,
    enable_memory_snapshot=True,
    secrets=[modal.Secret.from_name("commentlens-secrets")],
    scaledown_window=180,
    max_containers=2,
)
class CommentLensService:
    @modal.enter()
    def load_model(self):
        from core import CommentLensAnalyzer
        self.analyzer = CommentLensAnalyzer()

    @modal.fastapi_endpoint(method="POST")
    def analyze(self, payload: dict):
        video_id = payload.get("video_id", "")
        max_comments = payload.get("max_comments", 150)
        return self.analyzer.analyze(video_id, max_comments)