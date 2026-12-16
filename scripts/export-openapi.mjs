/**
 * Writes the Swagger document without a database or Keycloak: Nest runs in
 * preview mode (no provider is instantiated). Run `nest build` first.
 *
 *   npm run openapi:export -- <output.json> [path-prefix]
 *
 * With a prefix (e.g. `journal`; the leading slash is optional because Git
 * Bash rewrites `/journal` into a Windows path), only those paths and the schemas they
 * reference are kept, so a client can regenerate the types of one module.
 */
import fs from 'node:fs';
import { parse } from 'dotenv';

const [output, rawPrefix] = process.argv.slice(2);
const prefix = rawPrefix ? `/${rawPrefix.replace(/^\/+/, '')}` : undefined;
if (!output) {
  console.error('Usage: node scripts/export-openapi.mjs <output.json> [path-prefix]');
  process.exit(1);
}

// Placeholder values only satisfy env validation; nothing connects in preview.
const placeholders = parse(fs.readFileSync('.env.example'));
for (const [key, value] of Object.entries(placeholders)) {
  if (!process.env[key]) process.env[key] = value || '0';
}

const { NestFactory } = await import('@nestjs/core');
const { DocumentBuilder, SwaggerModule } = await import('@nestjs/swagger');
const { AppModule } = await import('../dist/app.module.js');

const app = await NestFactory.create(AppModule, { preview: true, logger: ['error'] });
const config = new DocumentBuilder()
  .setTitle('CEM Medical Expenses API')
  .setDescription('API documentation for CEM medical expense management.')
  .setVersion('1.0')
  .build();
let document = SwaggerModule.createDocument(app, config);

if (prefix) {
  const paths = Object.fromEntries(
    Object.entries(document.paths).filter(([path]) => path.startsWith(prefix)),
  );
  const kept = new Set();
  const collect = (node) => {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (key !== '$ref') {
        collect(value);
        continue;
      }
      const name = value.split('/').pop();
      if (kept.has(name)) continue;
      kept.add(name);
      collect(document.components.schemas[name]);
    }
  };
  collect(paths);
  document = {
    ...document,
    paths,
    components: {
      schemas: Object.fromEntries(
        [...kept].map((name) => [name, document.components.schemas[name]]),
      ),
    },
  };
}

fs.writeFileSync(output, JSON.stringify(document, null, 2));
console.log(`OpenAPI written to ${output} (${Object.keys(document.paths).length} paths).`);
process.exit(0);
