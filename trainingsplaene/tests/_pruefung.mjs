// _pruefung.mjs — kleines Gerüst für die Einheitentests.

let bestanden = 0;

export async function t(name, fn) {
  try { await fn(); bestanden += 1; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`FAIL  ${name}\n      ${e.stack || e.message}`); process.exitCode = 1; }
}

export const fertig = () => console.log(`\n${bestanden} Prüfungen bestanden.\n`);
