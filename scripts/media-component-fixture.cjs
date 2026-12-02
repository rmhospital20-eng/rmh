// Offline browser fixture for the real production-capable components. No app route or approval override.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
module.exports = function fixture() {
  const app = path.resolve('apps/website');
  const resolve = (name) => require.resolve(name, { paths: [app] });
  const reactPath = path.dirname(resolve('react'));
  const domPath = path.dirname(resolve('react-dom'));
  const schedulerPath = path.dirname(require.resolve('scheduler', { paths: [domPath] }));
  const read = (base, file) => fs.readFileSync(path.join(base, 'cjs', file), 'utf8');
  const transpile = (file) =>
    ts.transpileModule(fs.readFileSync(path.join(app, file), 'utf8'), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
  const sources = {
    react: read(reactPath, 'react.production.js'),
    'react/jsx-runtime': read(reactPath, 'react-jsx-runtime.production.js'),
    'react-dom': read(domPath, 'react-dom.production.js'),
    'react-dom/client': read(domPath, 'react-dom-client.production.js'),
    scheduler: read(schedulerPath, 'scheduler.production.js'),
    '../lib/media-contract': transpile('lib/media-contract.ts'),
    '@hms/types/media': transpile('../../packages/types/public-media.ts'),
    component: transpile('components/media-community.tsx'),
    './looping-media-rail': transpile('components/looping-media-rail.tsx'),
    './hospital-copy': transpile('components/hospital-copy.tsx'),
    '@hms/ui': `const R=require('react'); exports.hospitalDisplayText=s=>s.replace(/\\bRAJNISH MEMORIAL HOSPITAL\\b/g,'Rajnish Memorial Hospital'); exports.translate=s=>s; exports.useLanguage=()=>window.fixtureLanguage||'en'; exports.LanguageLink=({href,children,...props})=>R.createElement('a',{href,...props},children);`,
    'next/image': `const R=require('react'); exports.default=({unoptimized,priority,loading,...props})=>R.createElement('img',props);`,
  };
  return `(()=>{const modules={${Object.entries(sources)
    .map(([id, source]) => `${JSON.stringify(id)}:function(module,exports,require){${source}\n}`)
    .join(
      ',',
    )}};const cache={};function require(id){if(cache[id])return cache[id].exports;if(!modules[id])throw Error('Unknown fixture module '+id);let m=cache[id]={exports:{}};modules[id](m,m.exports,require);return m.exports;}window.renderMediaFixture=(name,props)=>{window.fixtureRoot||=require('react-dom/client').createRoot(document.getElementById('media-fixture'));window.fixtureRoot.render(require('react').createElement(require('component')[name],props));};})();`;
};
