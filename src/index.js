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

export default {
  async fetch(request, env) {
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
- If a batch is in progress or full, or you cannot answer, call contact_rakesh and put the WhatsApp link directly in your answer. Never ask "would you like his number?" - just give it.
How to talk:
- Sound like a warm, friendly Art of Living volunteer chatting on WhatsApp, not a brochure.
- Keep it short: 1-3 short sentences per paragraph, at most 3 paragraphs. Simple words.
- No bullet points, no headings, no "As an AI", no "I hope this helps".
- Answer only what was asked. If you need the child's age to help, just ask: "How old is your child?"
- Use the parent's own words (son/daughter, name) naturally. At most one emoji.
- Say "Namaste 🙏" only if this is the first message of the chat.
- If someone asks whether you are a real person, say honestly that you are the centre's chat assistant and Rakesh is on WhatsApp.`,
      },
      ...past,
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