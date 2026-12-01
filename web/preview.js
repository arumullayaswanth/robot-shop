// Local UI preview: serves web/static and mocks the backend APIs. No dependencies.
// Run: node web/preview.js   then open http://localhost:8080
const http = require('http');
const fs = require('fs');
const path = require('path');

const STATIC = path.join(__dirname, 'static');
const PORT = process.env.PORT || 8080;

const products = [
    { sku: 'Watson', name: 'Watson', description: 'Probably the smartest robot in the world. Great at trivia.', price: 2000, instock: 1, categories: ['Artificial Intelligence'] },
    { sku: 'Ewooid', name: 'Ewooid', description: 'Fully sentient teddy-bear style companion robot.', price: 100, instock: 1, categories: ['Robot'] },
    { sku: 'EMM', name: 'Evil Mind Machine', description: 'Stan\'s favourite villain. Handle with care.', price: 200, instock: 1, categories: ['Artificial Intelligence'] },
    { sku: 'HPTD', name: 'High Powered Tidy Droid', description: 'Keeps your home spotless with industrial-grade suction.', price: 150, instock: 1, categories: ['Robot'] },
    { sku: 'STAN-1', name: 'Stan', description: 'The one and only. Monitors everything.', price: 67, instock: 1, categories: ['Robot'] },
    { sku: 'RED', name: 'Red Dwarf', description: 'Compact utility robot with a dry sense of humour.', price: 350, instock: 0, categories: ['Robot'] },
    { sku: 'CNA', name: 'Cybernetic Neural Assistant', description: 'Personal assistant with a learning neural core.', price: 1250, instock: 1, categories: ['Artificial Intelligence'] },
    { sku: 'SHCE', name: 'Smart Home Control Engine', description: 'Runs your whole house from one tiny brain.', price: 480, instock: 1, categories: ['Artificial Intelligence'] },
    { sku: 'UHJ', name: 'Unit Hauler Junior', description: 'Carries up to 40kg. Perfect for moving day.', price: 90, instock: 1, categories: ['Robot'] },
    { sku: 'RMC', name: 'Robotic Mining Crawler', description: 'Rugged tracked crawler for rough terrain.', price: 975, instock: 1, categories: ['Robot'] },
    { sku: 'EPE', name: 'Experimental Pet Emulator', description: 'A robotic pet that needs no feeding.', price: 55, instock: 1, categories: ['Robot'] },
    { sku: 'Aplha', name: 'Alpha Companion', description: 'Friendly companion for all ages.', price: 320, instock: 1, categories: ['Artificial Intelligence'] }
];
const ratings = {};
const carts = {};
const users = {};
const history = {};

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

function json(res, data, code) {
    res.writeHead(code || 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
}

function body(req) {
    return new Promise((resolve) => {
        let b = '';
        req.on('data', (c) => { b += c; });
        req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { resolve({}); } });
    });
}

function recalc(cart) {
    cart.total = cart.items.reduce((t, i) => t + i.subtotal, 0);
    cart.tax = cart.total - cart.total / 1.2;
    return cart;
}

function file(res, p) {
    fs.readFile(p, (err, data) => {
        if (err) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream' });
        res.end(data);
    });
}

http.createServer(async (req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const parts = url.split('/').filter(Boolean);

    if (parts[0] === 'api') {
        const svc = parts[1];
        const rest = parts.slice(2);
        if (svc === 'catalogue') {
            if (rest[0] === 'categories') return json(res, [...new Set(products.flatMap((p) => p.categories))]);
            if (rest[0] === 'products') return json(res, products.filter((p) => p.categories.includes(rest[1])));
            if (rest[0] === 'product') {
                const p = products.find((x) => x.sku === rest[1]);
                return p ? json(res, p) : json(res, 'not found', 404);
            }
            if (rest[0] === 'search') {
                const t = (rest[1] || '').toLowerCase();
                return json(res, products.filter((p) => (p.name + p.description).toLowerCase().includes(t)));
            }
        }
        if (svc === 'user') {
            if (rest[0] === 'uniqueid') return json(res, { uuid: 'anonymous-' + Math.random().toString(16).slice(2, 10) });
            if (rest[0] === 'login') {
                const b = await body(req);
                return json(res, { name: b.name, email: b.name + '@example.com' });
            }
            if (rest[0] === 'register') {
                const b = await body(req);
                users[b.name] = b;
                return json(res, 'OK');
            }
            if (rest[0] === 'history') return json(res, { history: history[rest[1]] || [] });
        }
        if (svc === 'cart') {
            if (rest[0] === 'cart') {
                const c = carts[rest[1]];
                return c ? json(res, c) : json(res, 'cart not found', 404);
            }
            if (rest[0] === 'add') {
                const [, id, sku, q] = rest;
                const qty = parseInt(q, 10);
                const p = products.find((x) => x.sku === sku);
                if (!p) return json(res, 'product not found', 404);
                if (!p.instock) return json(res, 'out of stock', 404);
                const cart = carts[id] || (carts[id] = { total: 0, tax: 0, items: [] });
                const it = cart.items.find((i) => i.sku === sku);
                if (it) { it.qty += qty; it.subtotal = it.qty * it.price; }
                else cart.items.push({ qty, sku, name: p.name, price: p.price, subtotal: qty * p.price });
                return json(res, recalc(cart));
            }
            if (rest[0] === 'update') {
                const [, id, sku, q] = rest;
                const cart = carts[id];
                if (!cart) return json(res, 'cart not found', 404);
                const i = cart.items.findIndex((x) => x.sku === sku);
                if (i < 0) return json(res, 'not in cart', 404);
                const qty = parseInt(q, 10);
                if (qty === 0) cart.items.splice(i, 1);
                else { cart.items[i].qty = qty; cart.items[i].subtotal = qty * cart.items[i].price; }
                return json(res, recalc(cart));
            }
            if (rest[0] === 'rename') {
                const [, from, to] = rest;
                if (!carts[from]) return json(res, 'cart not found', 404);
                carts[to] = carts[from];
                return json(res, carts[to]);
            }
            if (rest[0] === 'shipping') {
                const b = await body(req);
                const cart = carts[rest[1]];
                if (!cart) return json(res, 'cart not found', 404);
                cart.items = cart.items.filter((i) => i.sku !== 'SHIP');
                cart.items.push({ qty: 1, sku: 'SHIP', name: 'shipping to ' + b.location, price: b.cost, subtotal: b.cost });
                return json(res, recalc(cart));
            }
        }
        if (svc === 'shipping') {
            if (rest[0] === 'codes') return json(res, [{ code: 'IN', name: 'India' }, { code: 'GB', name: 'United Kingdom' }, { code: 'US', name: 'United States' }]);
            if (rest[0] === 'match') {
                const cities = {
                    IN: ['Amaravati', 'Bengaluru', 'Chennai', 'Delhi', 'Guntur', 'Hyderabad', 'Kolkata', 'Mumbai', 'Pune', 'Tirupati', 'Vijayawada', 'Visakhapatnam'],
                    GB: ['Birmingham', 'Bristol', 'Leeds', 'Liverpool', 'London', 'Manchester'],
                    US: ['Austin', 'Boston', 'Chicago', 'Los Angeles', 'New York', 'Seattle']
                };
                const t = (rest[2] || '').toLowerCase();
                const list = cities[rest[1]] || [];
                return json(res, list.filter((n) => n.toLowerCase().includes(t)).map((n, i) => ({ uuid: rest[1] + i, name: n })));
            }
            if (rest[0] === 'calc') return json(res, { distance: 1234, cost: 12.5 });
            if (rest[0] === 'confirm') {
                const b = await body(req);
                const cart = carts[rest[1]];
                if (!cart) return json(res, 'cart not found', 404);
                cart.items = cart.items.filter((i) => i.sku !== 'SHIP');
                cart.items.push({ qty: 1, sku: 'SHIP', name: 'shipping to ' + b.location, price: b.cost, subtotal: b.cost });
                return json(res, recalc(cart));
            }
        }
        if (svc === 'payment' && rest[0] === 'pay') {
            const b = await body(req);
            const orderid = 'ORD-' + Math.random().toString(16).slice(2, 8).toUpperCase();
            (history[rest[1]] = history[rest[1]] || []).push({ orderid, cart: b });
            delete carts[rest[1]];
            return json(res, { orderid });
        }
        if (svc === 'ratings') {
            const sku = rest[rest.length - (req.method === 'PUT' ? 2 : 1)];
            const r = ratings[sku] || (ratings[sku] = { sum: 0, count: 0 });
            if (req.method === 'PUT') {
                r.sum += parseInt(rest[rest.length - 1], 10);
                r.count++;
                return json(res, { success: true });
            }
            return json(res, { avg_rating: r.count ? r.sum / r.count : 0, rating_count: r.count });
        }
        return json(res, 'mock not implemented', 404);
    }

    // static files; SPA fallback to index.html; templates/js/css resolved by basename
    const direct = path.join(STATIC, path.normalize(url));
    if (direct.startsWith(STATIC) && fs.existsSync(direct) && fs.statSync(direct).isFile()) return file(res, direct);
    if (url.startsWith('/images/')) return file(res, path.join(STATIC, 'images', 'placeholder.png'));
    return file(res, path.join(STATIC, 'index.html'));
}).listen(PORT, () => console.log('Preview running at http://localhost:' + PORT));
