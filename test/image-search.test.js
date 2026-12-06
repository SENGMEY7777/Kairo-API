const test = require('node:test');
const assert = require('node:assert/strict');

const {parseImageSearchHtml} = require('../core/executor');
const dbPool = require('../configs/db');

test.after(async () => {
    await dbPool.end();
});

test('extracts direct image URLs from encoded image-search markup', () => {
    const html = [
        '<a class="iusc" m="{&quot;murl&quot;:&quot;https://images.example.test/book.jpg?x=1&amp;y=2&quot;}"></a>',
        '<a class="iusc" m="{&quot;murl&quot;:&quot;https://images.example.test/library.jpg&quot;}"></a>',
    ].join('');

    assert.deepEqual(parseImageSearchHtml(html), [
        'https://images.example.test/book.jpg?x=1&y=2',
        'https://images.example.test/library.jpg',
    ]);
});
