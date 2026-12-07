const SHEET_URL = "https://docs.google.com/spreadsheets/d/19bSyxU3sX3-Qg6Ut2cAgpQGLGKitZOA-2QvR5YFy_G0/export?format=csv";
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...data] = rows;
  return data.map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

async function getUpcomingBatches() {
  const res = await fetch(SHEET_URL);
  const rows = parseCSV(await res.text());
  const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const lines = [];
  for (const r of rows) {
    if (r["Programme"] === "Announcement" || !r["Programme"]) continue;
    const start = r["Part 1 from"];
    const status = start && start < today
      ? `already started on ${start}, in progress`
      : `starts ${start || "dates to be announced"}`;
    lines.push(`${r["Programme"]} - ${r["Level"]} (${r["Format"]}): ${status}, ` +
      `${r["Part 1 time from"]} to ${r["Part 1 time to"]}, contribution Rs ${r["Contribution (Rs)"]}, ` +
      `batch full: ${r["Batch full"]}, register: ${r["Registration link"]}`);
  }
  return lines.join("\n");
}

function contactRakesh(reason) {
  return `WhatsApp Rakesh on 82172 30752: https://wa.me/918217230752 (reason: ${reason})`;
}

// HARD GUARDRAIL: every link and every amount must come from the sheet
function stickToSheet(answer, sheetText) {
  const links = answer.match(/https?:\/\/[^\s)\]"'<>]+/g) || [];
  for (let link of links) {
    link = link.replace(/[.,]+$/, "");
    if (link.startsWith("https://wa.me/918217230752")) continue;
    if (!sheetText.includes(link)) return link;
  }
  const amounts = answer.match(/(?:Rs\.?|₹)\s?[\d,]+/g) || [];
  for (const a of amounts) {
    const n = a.replace(/[^\d]/g, "");
    if (!sheetText.includes(`Rs ${n}`)) return a;
  }
  // any phone number must be Rakesh's (links removed first so form IDs don't count)
  const text = answer.replace(/https?:\/\/\S+/g, "").replace(/(\d)[\s-](?=\d)/g, "$1");
  const phones = text.match(/\d{10,12}/g) || [];
  for (const ph of phones) {
    if (!ph.endsWith("8217230752")) return ph;
  }
  return null; // null = everything came from the sheet
}

const TOOLS = [
  {
    type: "function",
    function: {
      name: "get_upcoming_batches",
      description: "Get current and upcoming batches: dates, timings, fees, whether the batch is full, and registration links. Use for ANY question about dates, timings, fees, availability or registering.",
      parameters: { type: "object", properties: {} },
    },
  },  {
    type: "function",
    function: {
      name: "contact_rakesh",
      description: "Give the visitor Rakesh's WhatsApp number to register, to ask something the other tools cannot answer, or to be told first when the next batch opens.",
      parameters: {
        type: "object",
        properties: {
          reason: { type: "string", description: "Why the visitor needs Rakesh" },
        },
        required: ["reason"],
      },
    },
  },
];

async function callOpenAI(env, messages) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: "gpt-4o-mini", messages, tools: TOOLS }),
  });
  const data = await res.json();
  return data.choices[0].message;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/batches") {
      return new Response(await getUpcomingBatches());
    }

    if (request.method !== "POST") {
      return new Response("Namaste! The AoL bot is running.");
    }

    const { message } = await request.json();

        const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

    const messages = [
      {
        role: "system",
        content: `You are a warm, brief assistant for Art of Living Nandini Layout, Bengaluru. Today is ${today}.
Rules:
- For ANY question about dates, timings, fees, availability or registering, ALWAYS call get_upcoming_batches first. Never guess.
- If a batch has already started, say it is in progress and new joiners must wait for the next batch.
- Match age STRICTLY: Juniors 5-8, Kids 8-12, Teens 13-18, Happiness Program adults 18+. Never suggest a batch for a different age group, even if it is the only one open.
- When someone wants to register, give the registration link from the tool result.
- Never offer to do anything you cannot do with your tools.
- If a batch is in progress or full, or you cannot answer, call contact_rakesh and put the WhatsApp link directly in your answer. Never ask "would you like his number?" - just give it.`,
      },
      { role: "user", content: message },
    ];

    let retried = false;
    for (let step = 0; step < 4; step++) {
      const reply = await callOpenAI(env, messages);
      if (!reply.tool_calls) {
        const sheet = await getUpcomingBatches();
        const bad = stickToSheet(reply.content || "", sheet);
        if (bad && !retried) {
          // one chance to self-correct: tell the model exactly what was wrong
          console.log("GUARD RETRY:", bad, "| answer was:", reply.content);
          retried = true;
          messages.push(reply);
          messages.push({ role: "user", content: `[System check] Your answer contained "${bad}", which is NOT in the tool results. Rewrite it using ONLY links, phone numbers and fees that appear in tool results. For contacting Rakesh, call contact_rakesh. Do not mention this check.` });
          continue;
        }
        if (bad) {
          console.log("GUARD BLOCKED:", bad, "| answer was:", reply.content);
          return Response.json({ answer: "Please WhatsApp Rakesh on 82172 30752 for the correct details: https://wa.me/918217230752", blocked: bad });
        }
        return Response.json({ answer: reply.content });
      }
      messages.push(reply);
      for (const call of reply.tool_calls) {
        let result = "Unknown tool";
        if (call.function.name === "get_upcoming_batches") {
          result = await getUpcomingBatches();
        }
        if (call.function.name === "contact_rakesh") {
          const args = JSON.parse(call.function.arguments);
          result = contactRakesh(args.reason);
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: result });
      }
    }
    return Response.json({ answer: "Sorry, I couldn't answer that. Please WhatsApp us on 82172 30752." });
  },
};