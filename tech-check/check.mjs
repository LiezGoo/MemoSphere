// Team: Liezel Anne Guim, Rechelle Casinto, Von Eiron Abion, Lorenz Felonia, Ivy Porcado
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const swipl = process.env.SWIPL || 'swipl';
const minimumNode = 22;
let failed = false;

function report(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? `: ${detail}` : ''}`);
  if (!ok) failed = true;
}

function runVersion(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => resolve({ error }));
    child.on('close', (code) => resolve({ code, output: `${stdout}${stderr}`.trim() }));
  });
}

const nodeMajor = Number(process.versions.node.split('.')[0]);
report('Node.js >= 22', nodeMajor >= minimumNode, `v${process.versions.node}`);

const prologVersion = await runVersion(swipl, ['--version']);
if (prologVersion.error || prologVersion.code !== 0) {
  report('SWI-Prolog 9.x', false, `could not run ${swipl} --version`);
  console.error('Install 64-bit SWI-Prolog 9.x, add its executable directory to PATH, and open a NEW terminal.');
  process.exit(1);
}

const versionText = prologVersion.output;
const versionOk = /SWI-Prolog version 9\./i.test(versionText);
report('SWI-Prolog 9.x', versionOk, versionText);
if (!versionOk) process.exit(1);

const serverPath = path.join(root, 'backend', 'src', 'access', 'server.pl');
const child = spawn(swipl, ['-q', serverPath], {
  cwd: root,
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
});
const lines = createInterface({ input: child.stdout });
const pending = [];
const queued = [];
let childError = '';
child.stderr.setEncoding('utf8').on('data', (chunk) => { childError += chunk; });
lines.on('line', (line) => {
  const waiter = pending.shift();
  if (waiter) waiter(line.trim());
  else queued.push(line.trim());
});

function nextLine(timeoutMs = 5000) {
  if (queued.length) return Promise.resolve(queued.shift());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const index = pending.indexOf(onLine);
      if (index >= 0) pending.splice(index, 1);
      reject(new Error(`Timed out after ${timeoutMs} ms waiting for Prolog response.${childError ? ` ${childError.trim()}` : ''}`));
    }, timeoutMs);
    function onLine(line) {
      clearTimeout(timer);
      resolve(line);
    }
    pending.push(onLine);
  });
}

async function send(term) {
  if (child.exitCode !== null) throw new Error(`SWI-Prolog exited with code ${child.exitCode}.${childError ? ` ${childError.trim()}` : ''}`);
  child.stdin.write(`${term}\n`);
  const answer = await nextLine();
  if (answer !== 'yes' && answer !== 'no') throw new Error(`Unexpected Prolog response ${JSON.stringify(answer)}.${childError ? ` ${childError.trim()}` : ''}`);
  return answer;
}

async function assertFact(term) {
  const answer = await send(`assertz(${term})`);
  if (answer !== 'yes') throw new Error(`Could not load fixture: ${term}`);
}

async function expect(label, term, expected) {
  const actual = await send(term);
  report(label, actual === expected, `expected ${expected}, got ${actual}`);
}

try {
  await assertFact('owner(owner)');
  await assertFact('entry(e1, text, "Entry 1", "A family memory mentioning Maria.", ["family"], [maria])');
  await assertFact('entry(e2, letter, "To my daughter", "A letter mentioning Maria.", [], [maria])');
  await assertFact('entry(e3, text, "Business note", "A business memory.", ["business"], [])');
  await assertFact('grant(maria, existence, mentioning(maria))');
  await assertFact('grant(maria, summary, tagged("family"))');
  await assertFact('release(maria, "To my daughter", "2040-05-01")');
  await assertFact('today("2040-04-30")');

  await expect('Before death, beneficiary sees nothing', 'may_see(maria, e1, existence)', 'no');
  await assertFact('death_triggered');
  await expect('Maria may see e1 existence', 'may_see(maria, e1, existence)', 'yes');
  await expect('Maria may see e1 summary', 'may_see(maria, e1, summary)', 'yes');
  await expect('Maria may not see e1 full', 'may_see(maria, e1, full)', 'no');
  await expect('Maria may not see unrelated e3', 'may_see(maria, e3, existence)', 'no');
  await expect('Stranger may not see e1', 'may_see(stranger, e1, existence)', 'no');
  await expect('Maria may not see unreleased letter', 'may_see(maria, e2, full)', 'no');
  await send('retractall(today(_))');
  await assertFact('today("2040-05-01")');
  await expect('Maria may see letter on release date', 'may_see(maria, e2, full)', 'yes');
  await expect('Non-whitelisted shell goal is rejected', 'shell(echo)', 'no');
} catch (error) {
  report('Prolog access-rule integration', false, error instanceof Error ? error.message : String(error));
} finally {
  child.stdin.end();
  child.kill();
}

process.exitCode = failed ? 1 : 0;

