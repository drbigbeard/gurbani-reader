// Lists that several screens share, read once from the reading database, and the rules
// for how Banis, contributors and Raags are named, grouped and ordered (owner's rulings).

import { corpusGateway } from '../lib/gateway';
import { buildBaniEntries, orderSanskar } from './rules';

export * from './rules';

const once = <T,>(load: () => Promise<T>) => {
  let value: Promise<T> | null = null;
  return () => {
    value ??= load().catch(error => { value = null; throw error; });
    return value;
  };
};

export const allBanis = once(() => corpusGateway.namedBanis('all'));
export const allCollections = once(() => corpusGateway.tggspCollections());
export const allContributors = once(() => corpusGateway.contributorSummaries(1000, 'all'));
export const allRaags = once(() => corpusGateway.raagSummaries('source:G'));

export async function baniEntries() {
  const [banis, collections] = await Promise.all([allBanis(), allCollections()]);
  return buildBaniEntries(banis, collections);
}

export async function sanskarEntries() {
  return orderSanskar(await allCollections());
}
