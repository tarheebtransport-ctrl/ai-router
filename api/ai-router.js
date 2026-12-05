module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-router-secret");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed. Use POST." });
  }

  if (process.env.ROUTER_SECRET) {
    const clientSecret = req.headers["x-router-secret"];
    if (clientSecret !== process.env.ROUTER_SECRET) {
      return res.status(401).json({ error: "Unauthorized" });
    }
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const provider = (body.provider || "gemini").toLowerCase();
    const message = body.message || body.prompt || "";
    const systemPrompt = body.systemPrompt || "";

    if (!message) {
      return res.status(400).json({ error: "Missing 'message' field" });
    }

    let replyText = "";

    // 1. التوجيه إلى Gemini
    if (provider === "gemini") {
      const model = body.model || "gemini-2.5-flash";
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;

      const payload = {
        contents: [{ role: "user", parts: [{ text: message }] }],
      };
      if (systemPrompt) {
        payload.systemInstruction = { parts: [{ text: systemPrompt }] };
      }

      const response = await fetch(geminiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Gemini API Error");
      replyText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    }

    // 2. التوجيه إلى Claude
    else if (provider === "claude") {
      const model = body.model || "claude-3-5-sonnet-latest";
      const claudeUrl = "https://api.anthropic.com/v1/messages";

      const payload = {
        model: model,
        max_tokens: body.max_tokens || 1024,
        messages: [{ role: "user", content: message }],
      };
      if (systemPrompt) payload.system = systemPrompt;

      const response = await fetch(claudeUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": process.env.CLAUDE_API_KEY,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Claude API Error");
      replyText = data.content?.[0]?.text || "";
    }

    // 3. التوجيه إلى Groq
    else if (provider === "groq") {
      const model = body.model || "llama-3.3-70b-versatile";
      const groqUrl = "https://api.groq.com/openai/v1/chat/completions";

      const messages = [];
      if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
      messages.push({ role: "user", content: message });

      const response = await fetch(groqUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${process.env.GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model: model,
          messages: messages,
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Groq API Error");
      replyText = data.choices?.[0]?.message?.content || "";
    }

    else {
      throw new Error("Unsupported provider. Use 'gemini', 'claude', or 'groq'.");
    }

    return res.status(200).json({ success: true, provider, reply: replyText });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
};
