import { createClient } from '@libsql/client';

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { loadColorschemesForRepositories } from '../src/services/colorschemes.ts';

const repositoryBatchSize = 100;
const outputPath = path.join(
  process.cwd(),
  'public',
  'search',
  'repositories.json',
);

function getDatabaseURL() {
  const url = process.env.DATABASE_URL ?? 'file:./database/vimcolorschemes.db';

  if (!url.startsWith('file:')) {
    return url;
  }

  const filePath = url.slice('file:'.length);
  if (path.isAbsolute(filePath)) {
    return url;
  }

  return `file:${path.join(process.cwd(), filePath)}`;
}

function rowToDTO(row, vimColorSchemes) {
  return {
    name: row.name,
    owner: { name: row.owner_name },
    description: row.description || '',
    githubCreatedAt: new Date(row.github_created_at).toJSON(),
    pushedAt: new Date(row.pushed_at).toJSON(),
    githubURL: row.github_url || '',
    stargazersCount: row.stargazers_count || 0,
    weekStargazersCount: row.week_stargazers_count || 0,
    vimColorSchemes,
  };
}

export function buildSearchManifest(repositoryRows, colorschemesByRepo) {
  return repositoryRows.map(row =>
    rowToDTO(row, colorschemesByRepo.get(row.id) ?? []),
  );
}

export async function loadSearchManifest(client) {
  const { rows } = await client.execute(
    `SELECT r.id, r.owner_name, r.name, r.description, r.github_url, r.stargazers_count, r.week_stargazers_count, r.github_created_at, r.pushed_at
     FROM repositories r
     WHERE r.has_dark = 1 OR r.has_light = 1
     ORDER BY r.week_stargazers_count DESC, r.id`,
  );

  const repositories = [];
  for (let i = 0; i < rows.length; i += repositoryBatchSize) {
    const batch = rows.slice(i, i + repositoryBatchSize);
    const repositoryIds = batch.map(row => row.id);
    const colorschemesByRepo = await loadColorschemesForRepositories(
      client,
      repositoryIds,
    );
    repositories.push(...buildSearchManifest(batch, colorschemesByRepo));
  }

  return repositories;
}

async function main() {
  const client = createClient({
    url: getDatabaseURL(),
    authToken: process.env.DATABASE_AUTH_TOKEN,
  });

  const repositories = await loadSearchManifest(client);

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify(repositories));

  console.log(
    `Generated search manifest with ${repositories.length} repositories at ${outputPath}`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(error => {
    console.error(error);
    process.exit(1);
  });
}
