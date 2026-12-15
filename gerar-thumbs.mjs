// Node 18+. Uso:  node gerar-thumbs.mjs "https://url-do-video" [intervalo]
import AdmZip from 'adm-zip';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { GH_TOKEN, GH_REPO, GH_WORKFLOW = 'thumbs.yml', GH_REF = 'main' } = process.env;
const HEADERS = {
  Authorization: `Bearer ${GH_TOKEN}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function gh(p, init = {}) {
  const res = await fetch(`https://api.github.com/repos/${GH_REPO}${p}`, {
    ...init,
    headers: { ...HEADERS, ...init.headers },
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} em ${p}: ${await res.text()}`);
  return res;
}

export async function gerarThumbs(videoUrl, { interval = 10, outDir = './out', timeoutMin = 30 } = {}) {
  if (!GH_TOKEN || !GH_REPO) throw new Error('Defina GH_TOKEN e GH_REPO (usuario/repo)');
  const requestId = randomUUID().slice(0, 8);

  // 1) dispara o workflow
  await gh(`/actions/workflows/${GH_WORKFLOW}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({
      ref: GH_REF,
      inputs: { request_id: requestId, video_url: videoUrl.trim(), interval: String(interval) },
    }),
  });

  // 2) acha a execução pelo request_id (run-name = "thumbs <id>")
  let run;
  for (let i = 0; i < 30 && !run; i++) {
    await sleep(3000);
    const { workflow_runs } = await (
      await gh(`/actions/workflows/${GH_WORKFLOW}/runs?event=workflow_dispatch&per_page=20`)
    ).json();
    run = workflow_runs.find(r => r.display_title?.includes(requestId));
  }
  if (!run) throw new Error('Execução não encontrada após 90 s');
  console.log('Run:', run.html_url);

  // 3) espera terminar
  const deadline = Date.now() + timeoutMin * 60_000;
  while (run.status !== 'completed') {
    if (Date.now() > deadline) throw new Error('Tempo esgotado esperando o workflow');
    await sleep(5000);
    run = await (await gh(`/actions/runs/${run.id}`)).json();
  }
  if (run.conclusion !== 'success') throw new Error(`Workflow terminou com "${run.conclusion}": ${run.html_url}`);

  // 4) baixa o artifact (zip) e extrai em memória
  const { artifacts } = await (await gh(`/actions/runs/${run.id}/artifacts`)).json();
  const art = artifacts.find(a => a.name === `thumbs-${requestId}`);
  if (!art) throw new Error('Artifact não encontrado');
  const zip = new AdmZip(Buffer.from(await (await gh(`/actions/artifacts/${art.id}/zip`)).arrayBuffer()));
  const files = {};
  for (const e of zip.getEntries()) if (!e.isDirectory) files[e.entryName] = e.getData();

  // 5) apaga o artifact do GitHub (libera cota); falha aqui não importa
  await gh(`/actions/artifacts/${art.id}`, { method: 'DELETE' }).catch(() => { });

  // 6) salva em disco (opcional)
  const dir = path.join(outDir, requestId);
  await mkdir(dir, { recursive: true });
  for (const [name, buf] of Object.entries(files)) await writeFile(path.join(dir, name), buf);

  return {
    dir,
    vtt: files['thumbs.vtt'].toString('utf8'),
    meta: JSON.parse(files['meta.json'].toString('utf8')),
    sprites: Object.fromEntries(Object.entries(files).filter(([n]) => n.endsWith('.jpg'))), // nome -> Buffer
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [url, interval] = process.argv.slice(2);
  if (!url) { console.error('Uso: node gerar-thumbs.mjs <url> [intervalo]'); process.exit(1); }
  const r = await gerarThumbs(url, { interval: Number(interval) || 10 });
  console.log(`Pronto: ${Object.keys(r.sprites).length} sprites + thumbs.vtt em ${r.dir}`);
}
