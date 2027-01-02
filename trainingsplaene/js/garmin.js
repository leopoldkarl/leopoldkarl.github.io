// garmin.js — das Abgleich-Programm für Windows, mit der Adresse des Athleten.

/** Vorlage garmin-abgleich.cmd -> fertige Datei. cmd verlangt Windows-Zeilenenden. */
export function programm(vorlage, adresse) {
  if (!/^https?:\/\/[A-Za-z0-9.:/_-]+$/.test(adresse)) throw new Error('Unerwartete Adresse.');
  return vorlage.replace('{{ADRESSE}}', adresse).replace(/\r?\n/g, '\r\n');
}

export async function ladeProgramm(adresse) {
  const r = await fetch(new URL('../garmin-abgleich.cmd', import.meta.url), { cache: 'no-cache' });
  if (!r.ok) throw new Error(`garmin-abgleich.cmd: ${r.status}`);
  return new Blob([programm(await r.text(), adresse)], { type: 'application/octet-stream' });
}
