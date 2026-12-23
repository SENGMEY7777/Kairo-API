const test = require('node:test');
const assert = require('node:assert/strict');

const {createLogoSvg} = require('../tools/imageGenerator');

test('logo fallback uses the quoted user brief instead of internal constraints', () => {
    const prompt = 'Create a professional logo based exactly on this user brief: "give me generate logo php". Do not assume ecommerce or use shopping bags unless requested.';
    const svg = createLogoSvg(prompt);

    assert.match(svg, /<tspan[^>]*>PHP<\/tspan>/);
    assert.doesNotMatch(svg, /E-COMMERCE/);
    assert.match(svg, /A clean technology logo generated from the user prompt/);
});
