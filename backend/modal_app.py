import modal
import os
MODEL_NAME = "cardiffnlp/twitter-xlm-roberta-base-sentiment-multilingual"
ONNX_DIR = "/model_cache/onnx_int8"


def build_onnx_model():
    import inspect
    import os
    from pathlib import Path
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer
    from onnxruntime.quantization import QuantType, quantize_dynamic

    model_name = "cardiffnlp/twitter-xlm-roberta-base-sentiment-multilingual"
    out_dir = Path("/model_cache/onnx_int8")
    out_dir.mkdir(parents=True, exist_ok=True)
    fp32_path = out_dir / "model_fp32.onnx"
    int8_path = out_dir / "model_int8.onnx"

    tok = AutoTokenizer.from_pretrained(model_name)
    model = AutoModelForSequenceClassification.from_pretrained(model_name)

    # Reorder CardiffNLP [0:Neg, 1:Neu, 2:Pos] -> [0:Neu, 1:Pos, 2:Neg] BEFORE export
    with torch.no_grad():
        reorder = [1, 2, 0]
        model.classifier.out_proj.weight.copy_(model.classifier.out_proj.weight[reorder])
        model.classifier.out_proj.bias.copy_(model.classifier.out_proj.bias[reorder])

    model.eval()
    tok.save_pretrained(out_dir)

    dummy = tok(
        ["sample comment"],
        return_tensors="pt",
        padding=True,
        truncation=True,
        max_length=96,
    )

    export_kwargs = {
        "input_names": ["input_ids", "attention_mask"],
        "output_names": ["logits"],
        "dynamic_axes": {
            "input_ids": {0: "batch", 1: "seq"},
            "attention_mask": {0: "batch", 1: "seq"},
            "logits": {0: "batch"},
        },
        "opset_version": 17,
    }
    if "dynamo" in inspect.signature(torch.onnx.export).parameters:
        export_kwargs["dynamo"] = False

    torch.onnx.export(
        model,
        (dummy["input_ids"], dummy["attention_mask"]),
        str(fp32_path),
        **export_kwargs,
    )

    quantize_dynamic(str(fp32_path), str(int8_path), weight_type=QuantType.QInt8)
    os.remove(fp32_path)
    print("ONNX INT8 model ready:", int8_path)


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
    .env({
        "HF_HOME": "/model_cache",
        "ONNX_MODEL_DIR": ONNX_DIR,
        "OMP_NUM_THREADS": "4",
        "ORT_NUM_THREADS": "4",
    })
    .run_function(build_onnx_model)
    .add_local_python_source("core" , "redis_cache")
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
    .add_local_python_source("video_core", "video_server", "redis_cache")

)

app = modal.App("commentlens-api")


@app.function(secrets=[modal.Secret.from_name("commentlens-secrets")]) 
def some_function():
    os.getenv("YOUTUBE_API_KEY")
    os.getenv("UPSTASH_REDIS_REST_URL")             
    os.getenv("UPSTASH_REDIS_REST_TOKEN") 

@app.function(secrets=[modal.Secret.from_name("commentlens-video-secrets")])
def some_function():                              
    os.getenv("GEMINI_API_KEY")
    os.getenv("OPENROUTER_API_KEY")    
    os.getenv("XAI_API_KEY")                        
    os.getenv("GROQ_API_KEY")                         
    os.getenv("COHERE_API_KEY")  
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
    @modal.enter(snap=True)
    def load_model(self):
        from core import CommentLensAnalyzer
        self.analyzer = CommentLensAnalyzer()

    @modal.fastapi_endpoint(method="POST")
    def analyze(self, payload: dict):
        video_id = payload.get("video_id", "")
        max_comments = payload.get("max_comments", 150)
        return self.analyzer.analyze(video_id, max_comments)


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