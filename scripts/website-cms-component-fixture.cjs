// Actual client modules bundled for isolated UI review; no product route or authentication override.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
module.exports = function fixture() {
  const app = path.resolve('apps/portal'),
    sources = {},
    seen = new Set();
  const resolve = (name) => require.resolve(name, { paths: [app] });
  const add = (key, file) => {
    sources[key] = fs.readFileSync(file, 'utf8');
  };
  for (const [id, pkg, file] of [
    ['react', 'react', 'react.production.js'],
    ['react/jsx-runtime', 'react', 'react-jsx-runtime.production.js'],
    ['react-dom', 'react-dom', 'react-dom.production.js'],
    ['react-dom/client', 'react-dom', 'react-dom-client.production.js'],
  ])
    add(id, path.join(path.dirname(resolve(pkg)), 'cjs', file));
  add(
    'scheduler',
    path.join(
      path.dirname(require.resolve('scheduler', { paths: [path.dirname(resolve('react-dom'))] })),
      'cjs/scheduler.production.js',
    ),
  );
  sources['next/image'] =
    `exports.__esModule=true; exports.default=({unoptimized,priority,...p})=>require('react').createElement('img',p);`;
  const aliases = {
    '@hms/ui': 'packages/ui/index.tsx',
    '@hms/types': 'packages/types/index.ts',
    '@hms/types/website': 'packages/types/website.ts',
    '@hms/types/media': 'packages/types/public-media.ts',
    '@hms/validation/website': 'packages/validation/website.ts',
  };
  function visit(file) {
    file = path.resolve(file);
    const id = path.relative(process.cwd(), file).replaceAll('\\', '/');
    if (seen.has(id)) return id;
    seen.add(id);
    let source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText;
    source = source.replace(/require\("([^"]+)"\)/g, (match, name) => {
      if (sources[name]) return match;
      let candidate = aliases[name] || (name.startsWith('.') ? path.resolve(path.dirname(file), name) : '');
      if (!candidate) throw Error('Unsupported client fixture dependency ' + name + ' in ' + id);
      if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory())
        candidate = ['.tsx', '.ts', '.js', '/index.tsx', '/index.ts']
          .map((e) => candidate + e)
          .find((p) => fs.existsSync(p));
      if (!candidate) throw Error('Missing fixture dependency ' + name);
      return 'require(' + JSON.stringify(visit(candidate)) + ')';
    });
    sources[id] = source;
    return id;
  }
  const entry = visit('apps/portal/features/website/index.tsx');
  return `(()=>{const process={env:{NODE_ENV:'production',NEXT_PUBLIC_WEBSITE_URL:'http://127.0.0.1:3610'}};const modules={${Object.entries(
    sources,
  )
    .map(([id, s]) => `${JSON.stringify(id)}:function(module,exports,require){${s}\n}`)
    .join(
      ',',
    )}};const cache={};function require(id){if(cache[id])return cache[id].exports;if(!modules[id])throw Error('Missing '+id);const m=cache[id]={exports:{}};modules[id](m,m.exports,require);return m.exports;}window.mountCms=(permissions,key)=>{window.cmsRoot||=require('react-dom/client').createRoot(document.getElementById('cms-fixture'));require('react-dom').flushSync(()=>window.cmsRoot.render(require('react').createElement(require(${JSON.stringify(entry)}).WebsiteManagement,{permissions,role:'admin',key})));};})();`;
};
