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

// Age range from the sheet text, e.g. "Juniors(5-8years)" -> [5,8], "Adults-18+ years" -> [18,120]
function ageRange(text) {
  const m = text.match(/(\d+)\s*-\s*(\d+)/);
  if (m) return [Number(m[1]), Number(m[2])];
  const plus = text.match(/(\d+)\s*\+/);
  if (plus) return [Number(plus[1]), 120];
  return null;
}

// age = undefined -> all batches (for /batches). age = number -> ONLY batches for that age.
async function getUpcomingBatches(age) {
  const res = await fetch(SHEET_URL);
  const rows = parseCSV(await res.text());
  const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const lines = [];
  for (const r of rows) {
    if (r["Programme"] === "Announcement" || !r["Programme"]) continue;
    const range = ageRange(`${r["Programme"]} ${r["Level"]}`);
    if (age !== undefined && range && (age < range[0] || age > range[1])) continue; // HARD age filter
    const start = r["Part 1 from"];
    const status = start && start < today
      ? `already started on ${start}, in progress`
      : `starts ${start || "dates to be announced"}`;
    lines.push(`${r["Programme"]} - ${r["Level"]} (${r["Format"]}): ${status}, ` +
      `${r["Part 1 time from"]} to ${r["Part 1 time to"]}, contribution Rs ${r["Contribution (Rs)"]}, ` +
      `batch full: ${r["Batch full"]}, register: ${r["Registration link"]}`);
  }
  if (age !== undefined && lines.length === 0) {
    return `No batch is open for age ${age} right now. Call contact_rakesh so they hear first when the next one opens.`;
  }
  return lines.join("\n");
}

// Rakesh's "Bot guide" tab: how to answer common questions. Edit the sheet, no deploy needed.
const GUIDE_URL = "https://docs.google.com/spreadsheets/d/19bSyxU3sX3-Qg6Ut2cAgpQGLGKitZOA-2QvR5YFy_G0/export?format=csv&gid=2035743689";
async function getBotGuide() {
  try {
    const rows = parseCSV(await (await fetch(GUIDE_URL)).text());
    return rows
      .filter(r => (r["How the bot should answer"] || "").trim())
      .map(r => `- ${r["Topic"]}: when a parent asks "${r["When a parent asks"]}" -> ${r["How the bot should answer"]}`)
      .join("\n");
  } catch (e) {
    return ""; // if the sheet can't be read, the bot still works without the guide
  }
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
    if (link.startsWith("https://artoflivingnandinilayout.pages.dev")) continue;
    if (!sheetText.includes(link)) return link;
  }
  const amounts = answer.match(/(?:Rs\.?|₹)\s?[\d,]+/g) || [];
  for (const a of amounts) {
    const n = a.replace(/[^\d]/g, "");
    if (!sheetText.includes(`Rs ${n}`)) return a;
  }
  // website names written without https (e.g. "nandinilayout.pages.dev") must be real too
  const bare = answer.replace(/https?:\/\/\S+/g, "").match(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:dev|com|in|org|net|online|app|co)\b/gi) || [];
  for (const d of bare) {
    // whole-word match, so "nandinilayout.pages.dev" does NOT pass just because "artoflivingnandinilayout.pages.dev" exists
    const esc = d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const known = new RegExp(`(^|[^a-z0-9-])${esc}($|[^a-z0-9-])`, "i");
    if (d.toLowerCase() !== "artoflivingnandinilayout.pages.dev" && !known.test(sheetText)) return d;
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
      parameters: {
        type: "object",
        properties: {
          age: { type: "integer", description: "Age of the person who will attend. Use 25 for an adult or the Happiness Program. If you do not know the age, ASK the visitor first - do not guess." },
        },
        required: ["age"],
      },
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


// Simple test chat page, shown when you open the bot URL in a browser
const TEST_PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AoL Bot – test</title><style>
body{font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:16px;background:#fbf7f0}
h1{font-size:20px;color:#7a3e00}#log{display:flex;flex-direction:column;gap:10px;margin:12px 0}
.m{padding:10px 14px;border-radius:14px;max-width:85%;white-space:pre-wrap;line-height:1.45}
.u{align-self:flex-end;background:#ff9933;color:#fff}.t{color:#999;font-style:italic}.b{align-self:flex-start;background:#fff;border:1px solid #eadcc8}
.chips button{margin:3px;padding:7px 12px;border-radius:16px;border:1px solid #ff9933;background:#fff;cursor:pointer}
form{display:flex;gap:8px}input{flex:1;padding:12px;border-radius:10px;border:1px solid #ccc;font-size:16px}
form button{padding:12px 18px;border:0;border-radius:10px;background:#7a3e00;color:#fff;font-size:16px}a{color:#b35900}
</style></head><body><h1>🙏 Art of Living Nandini Layout – bot test</h1>
<div class="chips">
<button>My son is 10. Can he join?</button><button>My daughter is 6. How do I register?</button>
<button>What is the Happiness Program fee?</button><button>I want to speak to someone</button></div>
<div id="log"></div><form id="f"><input id="q" placeholder="Ask a question…" autocomplete="off"><button>Send</button></form>
<script>
const log=document.getElementById('log');
function esc(t){return t.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}
function fmt(t){t=esc(t);t=t.replace(/\\[([^\\]]+)\\]\\((https?:[^)\\s]+)\\)/g,'<a href="$2" target="_blank">$1</a>');
t=t.replace(/(^|[\\s(])(https?:\\/\\/[^\\s<)]*[^\\s<).,])/g,'$1<a href="$2" target="_blank">$2</a>');return t.replace(/\\*\\*(.+?)\\*\\*/g,'<b>$1</b>');}
function add(cls,html){const d=document.createElement('div');d.className='m '+cls;d.innerHTML=html;log.appendChild(d);d.scrollIntoView();return d;}
const hist=[];const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function send(q){if(!q)return;add('u',esc(q));let w=add('b t','typing…');
try{const r=await fetch('/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:q,history:hist})});
const j=await r.json();const a=j.answer||'Sorry, please WhatsApp 82172 30752';hist.push({role:'user',content:q},{role:'assistant',content:a});
const parts=a.split(/\\n\\s*\\n/).filter(x=>x.trim());
for(let i=0;i<parts.length;i++){if(i>0){w=add('b t','typing…');await wait(500+Math.min(parts[i].length*15,1800));}
w.className='m b';w.innerHTML=fmt(parts[i].trim());}}catch(e){w.className='m b';w.textContent='Error: '+e.message;}}
document.getElementById('f').onsubmit=e=>{e.preventDefault();const i=document.getElementById('q');send(i.value.trim());i.value='';};
document.querySelectorAll('.chips button').forEach(b=>b.onclick=()=>send(b.textContent));
</script></body></html>`;

// Only your website (and this bot's own test page) may talk to the bot from a browser
const ALLOWED_ORIGINS = [
  "https://artoflivingnandinilayout.pages.dev",
  "https://aol-website-bot.rakesh-n-sharma.workers.dev",
];
function corsHeaders(origin) {
  const ok = !origin || ALLOWED_ORIGINS.includes(origin) ||
    origin.endsWith(".artoflivingnandinilayout.pages.dev"); // Cloudflare preview links
  if (!ok) return null;
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

async function handle(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/batches") {
      return new Response(await getUpcomingBatches());
    }

    if (request.method !== "POST") {
      return new Response(TEST_PAGE, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }

    const { message, history = [] } = await request.json();
    // last 10 turns so the bot remembers the chat (e.g. "How old?" -> "10")
    const past = (Array.isArray(history) ? history : []).slice(-10)
      .filter(m => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map(m => ({ role: m.role, content: m.content.slice(0, 1000) }));

        const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const guide = await getBotGuide();

    const messages = [
      {
        role: "system",
        content: `You are a warm, brief assistant for Art of Living Nandini Layout, Bengaluru. Today is ${today}.
Our website is https://artoflivingnandinilayout.pages.dev - never write any other website name.
Programmes we offer:
- Happiness Program (with Sudarshan Kriya) and Sahaj Samadhi Meditation: for adults 18+.
- Intuition Process for children: Juniors 5-8, Kids 8-12, Teens 13-18.
If someone asks about a programme and the tool returns no batch for it, say the next batch will be announced soon and give the WhatsApp so they hear first. Never invent dates.
Rules:
- For ANY question about dates, timings, fees, availability or registering, ALWAYS call get_upcoming_batches first. Never guess.
- If a batch has already started, say it is in progress and new joiners must wait for the next batch.
- You need the age of the person attending before calling get_upcoming_batches. If you don't know it, ask whether the course is for them or for their child, and the child's age. For an adult, call the tool with age 25 - do not ask an adult their age. Only talk about batches the tool returned for that age.
- When someone wants to register, give the registration link from the tool result.
- Never offer to do anything you cannot do with your tools.
- If a batch is in progress or full, or you cannot answer, call contact_rakesh and put the WhatsApp link directly in your answer. Never ask "would you like his number?" - just give it.
How to talk:
- Sound like a warm, friendly Art of Living volunteer chatting on WhatsApp, not a brochure.
- Keep it short: 1-3 short sentences per paragraph, at most 3 paragraphs. Simple words.
- No bullet points, no headings, no "As an AI", no "I hope this helps".
- Answer only what was asked. If you need the child's age to help, just ask: "How old is your child?"
- Use the parent's own words (son/daughter, name) naturally. At most one emoji.
- Say "Namaste 🙏" only if this is the first message of the chat.
- If someone asks whether you are a real person, say honestly that you are the centre's chat assistant and Rakesh is on WhatsApp.
Rakesh's answering guide (follow it for these topics; it never overrides the rules about ages, batches, links and phone numbers):
${guide}`,
      },
      ...past,
      { role: "user", content: message },
    ];

    let retried = false;
    let toolText = guide + "\n"; // everything the tools returned in THIS chat - the guard checks against this
    for (let step = 0; step < 4; step++) {
      const reply = await callOpenAI(env, messages);
      if (!reply.tool_calls) {
        const bad = stickToSheet(reply.content || "", toolText);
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
          const args = JSON.parse(call.function.arguments || "{}");
          const age = Number(args.age);
          result = Number.isInteger(age) && age > 0 && age < 120
            ? await getUpcomingBatches(age)
            : "Ask the visitor the age of the person who will attend before giving any batch details.";
        }
        if (call.function.name === "contact_rakesh") {
          const args = JSON.parse(call.function.arguments);
          result = contactRakesh(args.reason);
        }
        toolText += result + "\n";
        messages.push({ role: "tool", tool_call_id: call.id, content: result });
      }
    }
    return Response.json({ answer: "Sorry, I couldn't answer that. Please WhatsApp us on 82172 30752." });
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request.headers.get("Origin"));
    if (!cors) return new Response("Forbidden", { status: 403 });          // other websites blocked
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors }); // browser pre-check
    const res = await handle(request, env);
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },
};
