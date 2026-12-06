window.COMMENTLENS_CONFIG = {
  // Comments Sentiment Backends (Priority 1: Modal -> Priority 2: HF Space)
  COMMENTS_PROVIDERS: [
    {
      id: "modal",
      name: "Modal",
      type: "rest",
      url: "https://chirag-sharma1008cs--commentlens-api-commentlensservice-analyze.us-east.modal.run"
    },
    {
      id: "huggingface",
      name: "HF Space",
      type: "gradio",
      url: "https://abhishek2775-commentlens-api.hf.space",
      token: window.COMMENTLENS_HF_TOKEN || ""
    }
  ],

  // LLM & Video Backends (Priority 1: Render -> Priority 2: Modal Video API)
  LLM_PROVIDERS: [
    { id: "vercel",  name: "Vercel",  url: "https://commentlens-video.vercel.app/" },
    { id: "netlify", name: "Netlify", url: "https://commentlens-video.netlify.app/" },
    { id: "render",  name: "Render",  url: "https://commentlens-video.onrender.com" },
    { id: "modal",   name: "Modal",   url: "https://chirag-sharma1008cs--commentlens-api-video-api.modal.run" },
    { id: "aws",  name: "AWS",     url: "https://k5sqnxzsa4y6exekms4g4e6ovu0johtc.lambda-url.ap-southeast-2.on.aws" }
  ],
  WEB_DASHBOARD_URL: "https://commentlens-web.vercel.app/",
};

