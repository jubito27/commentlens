
import os
import sys
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, pipeline
from langchain_huggingface import HuggingFacePipeline, ChatHuggingFace
from langchain_core.messages import SystemMessage, HumanMessage, AIMessage
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser

def load_offline_chat_model(
    model_source: str = '/mnt/WindowsD/Artificial Intelligence/offline_model',
    max_new_tokens: int = 256,
    temperature: float = 0.7,
    top_p: float = 0.9,
    repetition_penalty: float = 1.15,
) -> ChatHuggingFace:
    """
    Loads the model completely offline using local_files_only=True.
    
    Args:
        model_source: Model ID (from cache) or direct local folder path.
        max_new_tokens: Max tokens to generate.
        temperature: Sampling temperature.
        top_p: Nucleus sampling.
        repetition_penalty: Penalty to prevent repetition.
        
    Returns:
        ChatHuggingFace instance.
    """
    print(f"[*] Loading model OFFLINE from: {model_source}")
    print("    (local_files_only=True -> Zero internet required)")

    # Load Tokenizer & Model strictly from local files
    tokenizer = AutoTokenizer.from_pretrained(
        model_source,
        local_files_only=True
    )
    
    model = AutoModelForCausalLM.from_pretrained(
        model_source,
        torch_dtype=torch.float32,
        low_cpu_mem_usage=True,
        local_files_only=True
    )
    model.to("cpu")

    # Create Hugging Face pipeline
    pipe = pipeline(
        "text-generation",
        model=model,
        tokenizer=tokenizer,
        max_new_tokens=max_new_tokens,
        temperature=temperature,
        top_p=top_p,
        repetition_penalty=repetition_penalty,
        do_sample=True,
        return_full_text=False,
    )

    # Wrap in LangChain
    llm = HuggingFacePipeline(pipeline=pipe)
    chat_model = ChatHuggingFace(llm=llm, tokenizer=tokenizer)

    print("[+] Offline ChatModel loaded successfully!\n")
    return chat_model


import os
import logging
from pathlib import Path
from typing import Union, Dict, Any
from langchain_huggingface import HuggingFaceEmbeddings

# Setup professional logging
logger = logging.getLogger("embedding_loader")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

def load_offline_embedding_model(
    model_source: Union[str, Path] = '/mnt/WindowsD/Artificial Intelligence/offline_embedding_model',
    device: str = "cpu",
    normalize_embeddings: bool = True
) -> HuggingFaceEmbeddings:
    """
    Loads a text embedding model strictly offline from a local directory.
    
    Args:
        model_source: Direct local folder path containing the saved model files.
        device: Hardware target for inference ("cpu", "cuda", "mps").
        normalize_embeddings: Whether to compute cosine similarity directly 
                              via dot product by normalising vectors.
        
    Returns:
        An operational HuggingFaceEmbeddings instance for RAG pipelines.
    """
    source_path = Path(model_source).resolve()
    logger.info(f"[*] Loading embedding model OFFLINE from: {source_path}")

    if not source_path.exists():
        raise FileNotFoundError(f"Local model path directory does not exist: {source_path}")

    # Configure hardware execution variables
    model_kwargs = {"device": device}
    
    # BGE models require specific instructions for query vs passage retrieval 
    # to maximize accuracy. We pass this via encode_kwargs.
    encode_kwargs = {
        "normalize_embeddings": normalize_embeddings,
        "batch_size": 32  # Optimized default batch processing size
    }

    try:
        # Enforce true offline usage via huggingface_hub environment flags
        os.environ["HF_HUB_OFFLINE"] = "1"
        
        # Initialize the native LangChain HuggingFace embedding component
        embedding_model = HuggingFaceEmbeddings(
            model_name=str(source_path),
            model_kwargs=model_kwargs,
            encode_kwargs=encode_kwargs,
            multi_process=False  # Set to True if doing massive parallel CPU batching
        )
        
        logger.info("[+] Offline HuggingFaceEmbeddings component loaded successfully!\n")
        return embedding_model

    except Exception as e:
        logger.critical(f"[-] Failed to load offline embedding model: {e}", exc_info=True)
        raise e
