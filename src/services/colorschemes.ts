import type { Client, Row } from '@libsql/client';

import type { ColorGroupDTO } from '@/models/DTO/colorGroup';
import type { ColorschemeDTO } from '@/models/DTO/colorscheme';

type ColorschemeMap = Map<number, ColorschemeDTO>;

const booleanColorGroupAttributes = [
  'bold',
  'italic',
  'underline',
  'undercurl',
  'underdouble',
  'underdotted',
  'underdashed',
  'strikethrough',
  'reverse',
] as const;

const COLORSCHEME_GROUP_COLS = `
  csg.background as csg_background,
  csg.name as csg_name,
  csg.hex_code as csg_hex_code,
  ${booleanColorGroupAttributes.map(name => `csg.${name} as csg_${name}`).join(', ')}
`;

export async function loadColorschemes(
  client: Client,
  repositoryId: number,
): Promise<ColorschemeDTO[]> {
  const result = await client.execute({
    sql: `SELECT cs.id as cs_id, cs.name as cs_name, ${COLORSCHEME_GROUP_COLS}
          FROM colorschemes cs
          LEFT JOIN colorscheme_groups csg ON csg.colorscheme_id = cs.id
          WHERE cs.repository_id = ?
          ORDER BY cs.id, csg.id`,
    args: [repositoryId],
  });

  return buildColorschemeDTOs(result.rows);
}

export async function loadColorschemesForRepositories(
  client: Client,
  repositoryIds: number[],
): Promise<Map<number, ColorschemeDTO[]>> {
  if (!repositoryIds.length) {
    return new Map();
  }

  const placeholders = repositoryIds.map(() => '?').join(', ');
  const result = await client.execute({
    sql: `SELECT cs.repository_id as repo_id, cs.id as cs_id, cs.name as cs_name, ${COLORSCHEME_GROUP_COLS}
          FROM colorschemes cs
          LEFT JOIN colorscheme_groups csg ON csg.colorscheme_id = cs.id
          WHERE cs.repository_id IN (${placeholders})
          ORDER BY cs.repository_id, cs.id, csg.id`,
    args: repositoryIds,
  });

  return buildColorschemesByRepo(result.rows);
}

export async function loadAllColorschemes(
  client: Client,
): Promise<Map<number, ColorschemeDTO[]>> {
  const result = await client.execute(
    `SELECT cs.repository_id as repo_id, cs.id as cs_id, cs.name as cs_name, ${COLORSCHEME_GROUP_COLS}
     FROM colorschemes cs
     LEFT JOIN colorscheme_groups csg ON csg.colorscheme_id = cs.id
     ORDER BY cs.repository_id, cs.id, csg.id`,
  );

  return buildColorschemesByRepo(result.rows);
}

function rowToColorGroup(
  row: Row,
  name: string,
  hexCode: string,
): ColorGroupDTO {
  const group: ColorGroupDTO = { name, hexCode };
  for (const attribute of booleanColorGroupAttributes) {
    const value: unknown = row[`csg_${attribute}`];
    if (value === true || value === 1) {
      group[attribute] = true;
    }
  }
  return group;
}

function appendColorschemeRow(colorschemeMap: ColorschemeMap, row: Row): void {
  const id = row.cs_id as number;
  const name = row.cs_name as string;

  if (!colorschemeMap.has(id)) {
    colorschemeMap.set(id, {
      name,
      backgrounds: [],
      data: { light: null, dark: null },
    });
  }

  const cs = colorschemeMap.get(id)!;
  const background = row.csg_background as string | null;
  const groupName = row.csg_name as string | null;
  const hexCode = row.csg_hex_code as string | null;

  if (background && groupName && hexCode) {
    const group = rowToColorGroup(row, groupName, hexCode);
    if (background === 'light') {
      if (!cs.data!.light) cs.data!.light = [];
      cs.data!.light.push(group);
      if (!cs.backgrounds.includes('light')) cs.backgrounds.push('light');
    } else if (background === 'dark') {
      if (!cs.data!.dark) cs.data!.dark = [];
      cs.data!.dark.push(group);
      if (!cs.backgrounds.includes('dark')) cs.backgrounds.push('dark');
    }
  }
}

function buildColorschemeDTOs(rows: Row[]): ColorschemeDTO[] {
  const colorschemeMap: ColorschemeMap = new Map();
  for (const row of rows) {
    appendColorschemeRow(colorschemeMap, row);
  }

  return Array.from(colorschemeMap.values());
}

export function buildColorschemesByRepo(
  rows: Row[],
): Map<number, ColorschemeDTO[]> {
  const repoMap = new Map<number, ColorschemeMap>();

  for (const row of rows) {
    const repoId = row.repo_id as number;
    if (!repoMap.has(repoId)) {
      repoMap.set(repoId, new Map());
    }

    appendColorschemeRow(repoMap.get(repoId)!, row);
  }

  const colorschemesByRepo = new Map<number, ColorschemeDTO[]>();
  for (const [repoId, colorschemeMap] of repoMap) {
    colorschemesByRepo.set(repoId, Array.from(colorschemeMap.values()));
  }

  return colorschemesByRepo;
}
