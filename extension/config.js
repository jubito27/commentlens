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
    {
      id: "render",
      name: "Render",
      url: "https://commentlens-video.onrender.com"
    },
    {
      id: "modal",
      name: "Modal",
      url: "https://chirag-sharma1008cs--commentlens-api-video-api.modal.run"
    }
  ],
  LLM_PROVIDERS: [
    { id: "vercel",  name: "Vercel",  url: "https://PASTE_YOUR_VERCEL_URL.vercel.app" },
    { id: "netlify", name: "Netlify", url: "https://PASTE_YOUR_NETLIFY_URL.netlify.app" },
    { id: "render",  name: "Render",  url: "https://PASTE_YOUR_RENDER_URL.onrender.com" },
    { id: "modal",   name: "Modal",   url: "https://chirag-sharma1008cs--commentlens-api-video-api.modal.run" }
    // { id: "aws",  name: "AWS",     url: "https://PASTE_AWS_LAMBDA_URL" } // Jab $100 credit backup add karo
  ]
};

