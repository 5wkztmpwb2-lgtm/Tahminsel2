const H = { accept: "*/*", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const calc = await (await fetch("https://cdnsc.nesine.com/10984617990/www/scripts/EventResultCalculator2.min.js?v=10984617990", { headers: H })).text();
const key = 'e=a+" / "+S';
const i = calc.indexOf(key);
console.log("IDX", i);
// the 3000 chars before the first score table: includes how a (half-time) and S (full-time) strings are built
const start = calc.lastIndexOf("function", i - 1500) > 0 ? calc.lastIndexOf("function", i - 1500) : i - 3000;
console.log("HEAD", JSON.stringify(calc.slice(Math.max(0, i - 2600), i + 20)));
