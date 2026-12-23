#!/usr/bin/env node
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const directory = resolve('public/assets/databases');
const keep = 'gurbani_reader_v18SQLite.db';
if (!existsSync(resolve(directory, keep))) throw new Error(`Required native database is missing: ${keep}`);

for(const file of readdirSync(directory)) if(file!==keep && /\.db/i.test(file)) throw new Error('Unexpected database asset: '+file);
