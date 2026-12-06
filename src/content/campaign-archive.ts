import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { parsePack, type ContentPack } from './pack';

export interface PackModel {
  label: string;
  path: string;
  kind: 'figure' | 'prop' | 'room';
}
export interface CampaignArchive {
  title: string;
  encounters: ContentPack[];
  models: PackModel[];
  assets: Record<string, Uint8Array>;
}

const maxBytes = 32 * 1024 * 1024;
const validPath = (name: string) =>
  /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.(?:glb|json)$/.test(name);

export function readCampaign(data: Uint8Array): CampaignArchive {
  if (data.byteLength > maxBytes) throw Error('Campaign archive exceeds 32 MiB.');
  const seen = new Set<string>();
  let expanded = 0;
  const files = unzipSync(data, { filter: file => {
    expanded += file.originalSize;
    if (seen.has(file.name) || seen.size >= 512 || expanded > maxBytes || !validPath(file.name)) {
      throw Error('Unexpected, duplicate, or oversized archive entry.');
    }
    seen.add(file.name);
    return true;
  } });
  function json(path: string): unknown {
    if (!files[path]) throw Error(`Missing ${path}.`);
    return JSON.parse(strFromU8(files[path]));
  }
  const raw = json('manifest.json') as Record<string, unknown> | null;
  if (!raw || raw.format !== 'libregloom-campaign' || raw.version !== 1
    || typeof raw.title !== 'string' || !raw.title.trim()
    || !Array.isArray(raw.encounters) || !raw.encounters.length || !Array.isArray(raw.models)) {
    throw Error('Invalid campaign manifest.');
  }
  const encounters = raw.encounters.map((path: unknown) => {
    if (typeof path !== 'string' || !/^encounters\/[a-z0-9_-]+\.json$/.test(path)) throw Error('Invalid encounter path.');
    return parsePack(json(path));
  });
  if (new Set(encounters.map(entry => entry.id)).size !== encounters.length) throw Error('Duplicate encounter ID.');
  const assets: Record<string, Uint8Array> = {};
  const models = raw.models.map((model: PackModel) => {
    if (!model || typeof model.label !== 'string' || !model.label.trim()
      || typeof model.path !== 'string' || !/^models\/[a-z0-9_-]+\.glb$/.test(model.path)
      || !['figure', 'prop', 'room'].includes(model.kind) || assets[model.path]) throw Error('Invalid model entry.');
    const asset = files[model.path];
    if (!asset || strFromU8(asset.subarray(0, 4)) !== 'glTF') throw Error(`Missing or invalid GLB at ${model.path}.`);
    assets[model.path] = asset;
    return { label: model.label, path: model.path, kind: model.kind };
  });
  return { title: raw.title, encounters, models, assets };
}

export function writeCampaign(campaign: CampaignArchive) {
  const files: Record<string, Uint8Array> = {};
  const encounters = campaign.encounters.map(encounter => {
    const path = `encounters/${encounter.id}.json`;
    files[path] = strToU8(JSON.stringify(encounter, null, 2));
    return path;
  });
  for (const model of campaign.models) files[model.path] = campaign.assets[model.path];
  files['manifest.json'] = strToU8(JSON.stringify({
    format: 'libregloom-campaign', version: 1, title: campaign.title, encounters, models: campaign.models,
  }, null, 2));
  return zipSync(files);
}
