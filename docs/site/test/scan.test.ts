import { expect, test } from 'vitest';
import { scan } from '../src/playground/scan.ts';

const found = (html: string) => scan(html).map(({ element, attribute }) => `${element} ${attribute}`.trim());

test.each([
	['<script>a()</script>', ['script']],
	['<script src="/a.js"></script>', ['script src']],
	['<svg><script>a()</script></svg>', ['script']],
	['<body onload="a()"><img src=x onerror="a()">', ['body onload', 'img onerror']],
	['<a href=" &#106;ava&#10;script:a()">x</a>', ['a href']],
	['<svg><a xlink:href="javascript:a()">x</a></svg>', ['a href']],
	['<svg><animate attributeName=href values="x;javascript:a()" /></svg>', ['animate values']],
	['<iframe srcdoc="<script>a()</script>"></iframe>', ['script']],
	['<iframe src="data:text/html,x"></iframe><object data="x.svg"></object>', ['iframe src', 'object data']],
	// Easy to miss, as the browser's `DOMParser` hides them or lets form fields shadow the properties of the form.
	['<noscript><p title="</noscript><img src=x onerror=a()>">', ['img onerror']],
	['<div><template shadowrootmode=open><img src onerror="a()"></template></div>', ['img onerror']],
	['<form onmouseover="a()"><input name=attributes><input name=childNodes></form>', ['form onmouseover']],
])('finds what could run in %s', (html, expected) => {
	expect(found(html)).toEqual(expected);
});

test.each([
	'<a href="https://example.com/javascript:x">x</a>',
	'<pre>&lt;script&gt;a()&lt;/script&gt;</pre>',
	'<!-- <script>a()</script> -->',
	'<script type="application/ld+json">{}</script>',
])('ignores %s', (html) => {
	expect(found(html)).toEqual([]);
});
