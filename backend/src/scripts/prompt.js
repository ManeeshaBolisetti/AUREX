const readline = require('node:readline');

// Terminals wrap pasted text in invisible control codes (such as ESC[200~ ... ESC[201~), and arrow
// keys send similar codes. They must never become part of a password.
function stripControlCodes(text) {
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\u001b[@-Z\\-_]/g, '');
}

// Asks questions in the PowerShell window. Passwords are typed without showing the characters.
// When the input is piped in (not typed), each answer is read from the next line instead; the
// automated checks use this.
function createPrompter() {
  const interactive = Boolean(process.stdin.isTTY);
  let lines = null;

  function nextPipedLine() {
    if (!lines) {
      lines = readline.createInterface({ input: process.stdin })[Symbol.asyncIterator]();
    }
    return lines.next().then((item) => (item.done ? '' : item.value));
  }

  function ask(question) {
    if (!interactive) {
      process.stdout.write(question);
      return nextPipedLine().then((answer) => { process.stdout.write('\n'); return answer; });
    }

    // The question is given to readline itself. Printing it separately gets erased when readline
    // redraws the line.
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    return new Promise((resolve) => rl.question(question, (answer) => { rl.close(); resolve(answer); }));
  }

  function askHidden(question) {
    if (!interactive) return ask(question);

    return new Promise((resolve) => {
      process.stdout.write(question);
      const stdin = process.stdin;
      let value = '';
      stdin.setRawMode(true);
      stdin.resume();
      stdin.setEncoding('utf8');

      function finish() {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
      }

      function onData(chunk) {
        const text = stripControlCodes(chunk);

        for (const character of text) {
          if (character === '\r' || character === '\n') {
            finish();
            resolve(value);
            return;
          }
          if (character === '\u0003') { // Ctrl+C
            finish();
            process.exit(130);
          }
          if (character === '\u007f' || character === '\b') {
            if (value.length > 0) {
              value = value.slice(0, -1);
              process.stdout.write('\b \b');
            }
          } else if (character >= ' ') {
            // One * per character shows that typing works, without showing the password.
            value += character;
            process.stdout.write('*');
          }
        }
      }
      stdin.on('data', onData);
    });
  }

  return { ask, askHidden };
}

module.exports = { createPrompter, stripControlCodes };
