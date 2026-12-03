const fs = require('node:fs');
const path = require('node:path');

const routesDir = path.join(__dirname, '..', '..', 'src', 'routes');
const appFile = path.join(__dirname, '..', '..', 'src', 'app.js');
const VERBS = ['get', 'post', 'patch', 'put', 'delete'];

const SAMPLE_ID = '11111111-1111-4111-8111-111111111111';

// Reads the route files and lists every route with who may use it. This reads the source on
// purpose: a new route is picked up automatically, so it cannot be added without the security
// tests below covering it.
//   guard: 'public' | 'login' | 'login-any' (also for people who must still change their password) | 'computer'
function listRoutes() {
  const mounts = [...fs.readFileSync(appFile, 'utf8').matchAll(/app\.use\('(\/api\/[\w-]+)', (\w+)\(/g)].map((match) => ({ prefix: match[1], name: match[2] }));
  const routes = [];

  for (const file of fs.readdirSync(routesDir).filter((name) => name.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(routesDir, file), 'utf8');
    for (const chunk of source.split(/^function /m).slice(1)) {
      const name = /^(\w+)\(/.exec(chunk)[1];
      const mount = mounts.find((entry) => entry.name === name);
      if (!mount) continue;
      const wholeRouterIsComputerOnly = /router\.use\(middleware\.requireLogin\(\), middleware\.requireApprovedComputer\)/.test(chunk);

      for (const match of chunk.matchAll(/router\.(get|post|patch|put|delete)\(\s*([`'])(.*?)\2\s*(?:,\s*([^,\n]+?))?\s*,/g)) {
        const [, verb, , routePath, firstGuard = ''] = match;
        let guard = 'public';
        if (wholeRouterIsComputerOnly || firstGuard.includes('computerOnly')) guard = 'computer';
        else if (firstGuard.includes('loginEvenIfPasswordMustChange')) guard = 'login-any';
        else if (firstGuard.includes('login') || firstGuard.includes('requireLogin')) guard = 'login';

        // A route written once for a list of names (items remove / return) is listed for each name.
        const urls = routePath.includes('${name}') ? ['remove', 'return'].map((word) => routePath.replace('${name}', word)) : [routePath];
        for (const url of urls) routes.push({ verb: verb.toUpperCase(), pattern: `${mount.prefix}${url === '/' ? '' : url}`, guard, file });
      }
    }
  }
  return routes;
}

// A pattern such as /api/items/:id/photo with its parameters filled in.
function fill(pattern, values = {}) {
  return pattern.replace(/:(\w+)/g, (all, name) => (name in values ? values[name] : name === 'key' ? 'sales' : name === 'format' ? 'xlsx' : name === 'code' ? 'ABC' : SAMPLE_ID));
}

module.exports = { listRoutes, fill, SAMPLE_ID, VERBS };
