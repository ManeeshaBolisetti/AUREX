# Phase 22 manual checklist: AI assistant (chat)

**What we built:**
- An **Assistant** page on the website and an **Assistant** tab on the phone. You type (or speak) a question in plain English and get a plain answer: today's rate, stock, items, sales, money owed, orders, old gold and (computer only) profit.
- **How it works, in simple words:** the backend gives a small AI model a list of "tools" (look up rates, look up stock...). The AI picks a tool, the backend runs it on your real records, and the AI turns the result into a sentence. The AI never opens the database itself and it is told to answer only from what the tool returned. Under each answer you see **Based on: Rates** (or Stock, Sales...) so you can tell the answer came from your records.
- **The AI runs on this PC (Ollama, model `qwen2.5:3b`).** It is free and nothing about the shop is sent over the internet. It needs about 2 GB of disk and works on your CPU, so an answer takes about 10 to 30 seconds (the first one after a long rest can take about a minute).
- **Privacy:** customer names, phone numbers and addresses are never given to the AI. Questions about money owed give only totals and counts.
- **The phone can only ask questions** (no profit, no changes). On the approved shop computer the assistant can also:
  - **Prepare a new rate** ("set 22K gold to 7300"). A card appears with a **Confirm** button. Nothing is saved until you press **Confirm**.
  - **Prepare a draft invoice** ("invoice for Asha with GLD-000001") and **a draft order** ("new order for Asha, bangles by 20 December"). A button opens the normal **New invoice** or **New order** screen already filled in. Nothing is issued or saved until you finish it there.
- **Speaking:** on the website the **Speak** button uses the microphone through Chrome or Edge. On the phone, tap the microphone key on the keyboard.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`. Use the rates, stock, customers and invoices you made in earlier checklists.

## Part A: set up the AI (once)

1. **Do:** Check Ollama is installed and the model is there:
   ```powershell
   & "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe" list
   ```
   **Expect:** A table with a line `qwen2.5:3b`.
   **If it fails:** If the command is not found, install Ollama from https://ollama.com/download. If the model line is missing run `& "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe" pull qwen2.5:3b` (about 2 GB).

2. **Do:** Check Ollama is running:
   ```powershell
   curl.exe http://127.0.0.1:11434/api/tags
   ```
   **Expect:** Text that contains `qwen2.5:3b`.
   **If it fails:** Open **Ollama** from the Start menu (a small llama icon appears near the clock), then try again.

3. **Do (optional):** Add these lines to `backend\.env` only if you want to change the defaults (see `backend\.env.example`): `OLLAMA_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT_SECONDS`. Keep `OLLAMA_URL` on this PC (`127.0.0.1`).

## Part B: automated tests

4. **Do:**
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd test
   cd ..\computer
   npm.cmd test
   npm.cmd run lint
   npm.cmd run build
   cd ..\mobile
   npm.cmd test
   ```
   **Expect:** Backend: the 19 tests in `phase22-ai-chat.test.js` pass (they use a pretend AI, so they are quick). Website: all tests pass, no lint errors, a `built in` line. Phone: all tests pass.
   **If it fails:** `npm.cmd install` in that folder and try again. If a website or phone test times out while the PC is busy, run each folder's tests one after the other, not at the same time.

## Part C: the website assistant (start the backend, open `http://localhost:3000`)

5. **Do:** Start the backend in its own window: `cd backend` then `npm.cmd run dev`.
   **Expect:** Among the start-up lines, `AI assistant ready (model qwen2.5:3b).` (it can appear a few seconds later).
   **If it says `AI assistant is off`:** do Part A, steps 1 and 2.

6. **Do:** Sign in on the approved shop computer and click **Assistant** in the left menu.
   **Expect:** A heading **Assistant**, example question buttons and an **Ask a question...** box. No red message.

7. **Do:** Click **What is today's gold rate?** (or type it and press **Send**).
   **Expect:** `Thinking...`, then within about a minute an answer such as `22K gold is Rs. 7,250.50 per gram` that matches the **Rates** page, with **Based on: Rates** under it.
   **If it fails:** A red message tells you if Ollama is off or the model is missing. A message about taking too long means the PC was busy: try again.

8. **Do:** Ask each of these and compare with the page named in brackets:
   - `How much stock do we have?` (Stock page: pieces and weight)
   - `How much did we sell today?` (Invoices page / Dashboard: Sales today)
   - `Which orders are overdue?` or `How many orders are open?` (Orders page)
   - `Is the gold chain still available?` (use a real item name from your Stock page)
   - `How much do customers owe us?` (Payments > Who owes: the total)
   - `What was our profit this month?` (Reports > Profit and loss)
   **Expect:** Each answer matches that page and shows **Based on:** the matching area. The money owed answer gives only a total and a count, no customer names.
   **If an answer is wrong:** tell me the question and what you saw. A small AI can misread an odd question; rephrasing usually helps, and the **Based on** line shows which records it used.

9. **Do:** Ask a follow-up that depends on the last answer, for example `And silver?` right after a gold rate question.
   **Expect:** It answers for silver.

10. **Do:** Ask something unrelated: `Who won the cricket match?`
    **Expect:** A short reply that it can only help with the shop, and **No shop records were looked at for this answer.**

## Part D: changes with a Confirm button (approved computer only)

11. **Do:** Type `Set 22K gold rate to 7300` and press **Send**.
    **Expect:** A card `Set Gold 22K to Rs. 7,300.00 per gram, dated <today>` with **Confirm** and **Cancel**. Open the **Rates** page in the left menu: the rate has **not** changed yet.

12. **Do:** Go back to **Assistant** (the conversation is still there) and press **Confirm**.
    **Expect:** `Saved.` Open **Rates**: Gold 22K shows Rs. 7,300.00 for today, with the note `Entered through the AI assistant`. Open **Audit history**: a `rate_added` row from you.

13. **Break it on purpose (a different rate, then cancel). Do:** Ask `Set 22K gold rate to 7250` and press **Cancel**.
    **Expect:** The card disappears and the rate stays Rs. 7,300.00.

14. **Break it on purpose (nonsense). Do:** Ask `Set 22K gold rate to 7250.555`.
    **Expect:** No card appears. The reply says the rate must have at most 2 decimals (or asks you to correct it).

15. **Do:** Ask `Make an invoice for <part of a real customer name> with <a real available item code, like GLD-000001>`.
    **Expect:** A card `Draft invoice ready` showing the customer and `1 piece(s) added`. Press **Open the invoice screen**: the **New invoice** screen opens with that customer and piece already added. Nothing is issued until you finish and issue it there. Check the **Invoices** list: no new invoice yet.
    **If the customer is empty:** more than one customer matched (or none); choose the customer on the screen.

16. **Do:** Ask `New order for <customer name>, bangles 22K, by <a future date>`.
    **Expect:** A card `Draft order ready`. Press **Open the new order screen**: **New order** opens with the customer, the notes and the delivery date filled in. You add the items and save it yourself.

## Part E: voice, the phone and breaking things

17. **Do (website, Chrome or Edge):** Click **Speak**, allow the microphone, say `what is the silver rate`, and wait.
    **Expect:** Your words appear in the question box (check them, then press **Send**).
    **If the Speak button is missing:** your browser has no speech recognition (use Chrome or Edge). If it says the microphone is blocked, click the lock icon in the address bar and allow the microphone. Note: Chrome's speech recognition may send the audio to Google; your shop records never leave this PC.

18. **Do (phone, on the shop Wi-Fi):** Open the app, tap **Assistant**, ask `What is today's gold rate?`
    **Expect:** The same answer as on the website. To speak, tap the microphone on the keyboard.

19. **Break it on purpose (phone cannot change things). Do:** On the phone ask `Set gold rate to 8000` and `What is our profit this month?`
    **Expect:** The reply says it can only be done on the shop computer. No card, no button. Check **Rates** on the website: unchanged.

20. **Break it on purpose (AI switched off). Do:** Close Ollama (right-click the llama icon near the clock > **Quit Ollama**), then ask any question on the website.
    **Expect:** A clear red message: `The AI assistant is not running on the shop computer. Start Ollama and try again.` The rest of the system (Rates, Stock, Invoices) works as normal. Start Ollama from the Start menu again.

21. **Break it on purpose (too many questions at once). Do:** Press **Send** on a question, then quickly ask 4 more on other browser tabs.
    **Expect:** Some are told `The assistant is busy with other questions. Try again in a moment.`; the others are answered one after another.

**Phase works if:** answers about rates, stock, sales, orders and owed money match the matching pages and say which records they came from; a rate is saved only after **Confirm** (and appears in the audit history); invoice and order drafts only open pre-filled screens; the phone can only ask questions; customer names never appear in answers; and a stopped Ollama gives a clear message without breaking anything else.

**Look at (optional):** DB Browser for SQLite > `metal_rates` (the confirmed rate, note `Entered through the AI assistant`) and `audit_logs` (action `rate_added`).

**Remember:** commit with git now: `git add -A` then `git commit -m "Phase 22: AI assistant"`.
