import { expect, test, vi } from 'vitest';
import { markdownToHtml } from '@picomark/browser';
import { htmlToMarkdown, htmlToMdast } from '@picomark/browser/html';
import * as lite from '@picomark/browser/html/lite';
import * as nodeHtml from '@picomark/node/html';
import { differences, expected, treeDifferences } from '../fixtures/html-markdown-expected.ts';
import { roundTripCases, unstableRoundTrips } from '../fixtures/round-trip.ts';
import { fuzzers, rng } from '../fuzz/fuzz.ts';

// The cases of node/html-markdown.test.ts, parsed by the browser instead of parse5. Chromium's and Firefox's parsers
// build the same trees for all of them (browsers can differ from parse5 8.1.1 on newer HTML: elements inside `select`,
// `<?…>` processing instructions).

// DOMParser gives no positions.
const withoutPositions = (value: unknown): unknown =>
	JSON.parse(JSON.stringify(value, (key, field) => (key === 'position' ? undefined : field)));

test.each(expected.cases)('htmlToMarkdown from @picomark/browser/html matches rehype-remark: $name', (example) => {
	expect(htmlToMarkdown(example.html, example.options)).toBe(differences.get(example.name) ?? example.markdown);
});

// The HTML of the other tests, with its options.
const inputs = [
	...expected.cases.map(({ name, html, options }) => ({ name, html, options })),
	...Object.entries(expected.fixtures).map(([name, { html }]) => ({ name, html, options: undefined })),
	...roundTripCases.map(([name, html, options]) => ({ name, html, options })),
];

test.each(inputs)(
	'htmlToMarkdown from @picomark/browser/html/lite matches @picomark/browser/html: $name',
	({ html, options }) => {
		expect(lite.htmlToMarkdown(html, options)).toBe(htmlToMarkdown(html, options));
	},
);

test.each(expected.cases)(
	'htmlToMdast from @picomark/browser/html matches rehype-remark without positions: $name',
	(example) => {
		const tree = expect(withoutPositions(htmlToMdast(example.html, example.options)));

		(treeDifferences.has(example.name) ? tree.not : tree).toStrictEqual(withoutPositions(example.mdast));
	},
);

test.each(Object.entries(expected.fixtures))(
	'htmlToMarkdown from @picomark/browser/html matches the unified pipeline on the bench fixture %s rendered to HTML',
	(_, { html, markdown }) => {
		expect(htmlToMarkdown(html)).toBe(markdown);
	},
);

test.each(roundTripCases)(
	'htmlToMarkdown from @picomark/browser/html writes Markdown that a round trip through markdownToHtml keeps: %s',
	(name, html, options) => {
		const markdown = htmlToMarkdown(html, options);
		const again = expect(htmlToMarkdown(markdownToHtml(markdown), options));

		(unstableRoundTrips.has(name) ? again.not : again).toBe(markdown);
	},
);

// Inputs and options from the `html` fuzzer, with a fixed seed.
const GENERATED = 1000;

test('@picomark/browser/html converts generated HTML as @picomark/node/html does', () => {
	const random = rng(1);

	for (let i = 0; i < GENERATED; i++) {
		const { parts, options } = fuzzers.html.generate(random);
		const html = parts.join('');
		const message = `input ${i}: ${JSON.stringify(html)}`;

		expect(htmlToMarkdown(html, options), message).toBe(nodeHtml.htmlToMarkdown(html, options));

		const mdast = withoutPositions(htmlToMdast(html, options));

		expect(mdast, message).toStrictEqual(withoutPositions(nodeHtml.htmlToMdast(html, options)));
	}
});

test('htmlToMarkdown reads a Document like the same HTML as a string', () => {
	const html = '<h1>Title</h1><p>Some <a href="/x">text</a></p>';
	const document = new DOMParser().parseFromString(html, 'text/html');

	expect(htmlToMarkdown(document)).toBe(htmlToMarkdown(html));
	expect(htmlToMarkdown(document)).toBe('# Title\n\nSome [text](/x)\n');
});

test('htmlToMarkdown reads attributes as written, not as resolved DOM properties', () => {
	const link = document.createElement('a');

	link.setAttribute('href', 'docs/page');
	link.textContent = 'page';
	expect(link.href).not.toBe('docs/page');
	expect(htmlToMarkdown(link)).toBe('[page](docs/page)\n');
});

test('htmlToMarkdown from @picomark/browser/html reads only the first 1000 attributes of an element', () => {
	const link = (n: number) => `<a ${Array.from({ length: n }, (_, i) => 'a' + i).join(' ')} href=u>x</a>`;

	expect(htmlToMarkdown(link(999))).toBe('[x](u)\n');
	expect(htmlToMarkdown(link(1000))).toBe('x\n');
});

test('htmlToMdast converts an Element as hast-util-to-mdast converts that element, in a root', () => {
	const paragraph = document.createElement('p');

	paragraph.innerHTML = 'a <b>b</b>';
	expect(htmlToMdast(paragraph)).toStrictEqual({
		type: 'root',
		children: [
			{
				type: 'paragraph',
				children: [
					{ type: 'text', value: 'a ' },
					{ type: 'strong', children: [{ type: 'text', value: 'b' }] },
				],
			},
		],
	});

	// Loose text in an element converts without the paragraph a document wraps it in.
	const span = document.createElement('span');

	span.innerHTML = ' a <i>b</i> ';
	expect(htmlToMdast(span)).toStrictEqual({
		type: 'root',
		children: [
			{ type: 'text', value: 'a ' },
			{ type: 'emphasis', children: [{ type: 'text', value: 'b' }] },
		],
	});
	expect(htmlToMdast(htmlDocument('a <i>b</i>').body).children[0].type).toBe('paragraph');
});

test('htmlToMdast converts Text, Comment and processing instruction nodes like hast-util-to-mdast, in a root', () => {
	expect(htmlToMdast(document.createTextNode(' a *b* '))).toStrictEqual({
		type: 'root',
		children: [{ type: 'text', value: 'a *b*' }],
	});
	expect(htmlToMdast(document.createComment('x'))).toStrictEqual({ type: 'root', children: [] });
	expect(htmlToMdast(document.createProcessingInstruction('x', 'y'))).toStrictEqual({ type: 'root', children: [] });
});

test('htmlToMarkdown reads the content of a noscript in the page like the same HTML as a string', () => {
	const html = '<p>a<noscript><img src=x.png alt=x></noscript>b</p>';
	const div = document.createElement('div');

	div.innerHTML = html;
	// With scripting on, the page's parser keeps noscript content as text.
	expect(div.querySelector('noscript')!.firstChild!.nodeType).toBe(Node.TEXT_NODE);
	expect(htmlToMarkdown(div)).toBe('a![x](x.png)b\n');
	expect(htmlToMarkdown(div)).toBe(htmlToMarkdown(html));

	// Scripts can add elements to it.
	div.querySelector('noscript')!.replaceChildren(Object.assign(new Image(), { alt: 'y', src: 'y.png' }));
	expect(htmlToMarkdown(div)).toBe('a![y](y.png)b\n');
});

test('htmlToMarkdown leaves out what scripts add to elements without content in HTML', () => {
	const names = 'area basefont bgsound col colgroup embed frame frameset keygen link meta param source track'.split(
		' ',
	);
	const div = document.createElement('div');

	for (const name of names) {
		const element = document.createElement(name);

		element.append(name);
		div.append(element);
	}

	div.append('shown');
	expect(htmlToMarkdown(div)).toBe('shown\n');
});

test('htmlToMarkdown lowercases tag names in documents other than HTML, as hast-util-from-dom does', () => {
	const xml = new DOMParser().parseFromString(
		'<DIV xmlns="http://www.w3.org/1999/xhtml"><P>a</P><UL><LI>b</LI></UL></DIV>',
		'application/xml',
	);

	expect(xml.documentElement.localName).toBe('DIV');
	expect(htmlToMarkdown(xml.documentElement)).toBe('a\n\n* b\n');
});

test('htmlToMarkdown reads attribute names case-insensitively in documents other than HTML, as hastscript does', () => {
	const xml = new DOMParser().parseFromString(
		'<P xmlns="http://www.w3.org/1999/xhtml"><A HREF="/x" TITLE="t">a</A></P>',
		'application/xml',
	);

	expect(htmlToMarkdown(xml.documentElement)).toBe('[a](/x "t")\n');
});

test('htmlToMarkdown finds the checkbox of a list item in nested paragraphs, which only DOM calls can build', () => {
	const list = document.createElement('ul');
	const paragraph = document.createElement('p');

	list.innerHTML = '<li><p></p></li>';
	paragraph.innerHTML = '<input type=checkbox checked>x';
	list.querySelector('p')!.append(paragraph);

	expect(htmlToMarkdown(list)).toBe('* [x] x\n');
});

test('htmlToMarkdown converts a DocumentFragment like a document', () => {
	const template = document.createElement('template');

	template.innerHTML = 'a <b>b</b><ul><li>c</ul>';
	expect(htmlToMarkdown(template.content)).toBe(htmlToMarkdown('a <b>b</b><ul><li>c</ul>'));
	expect(htmlToMdast(template.content).children.map((node) => node.type)).toStrictEqual(['paragraph', 'list']);
});

test('htmlToMarkdown leaves out the content of a template element, as hast does', () => {
	expect(htmlToMarkdown(htmlDocument('<p>a</p><template><p>b</p></template>'))).toBe('a\n');
});

test("htmlToMarkdown throws a clear error for strings where there's no DOMParser, as in Web Workers", () => {
	const paragraph = document.createElement('p');

	paragraph.textContent = 'a';
	vi.stubGlobal('DOMParser', undefined);

	try {
		expect(() => htmlToMarkdown('<p>a</p>')).toThrow(
			"picomark: @picomark/browser needs DOMParser to parse HTML strings, which this runtime doesn't have. Use @picomark/node instead.",
		);
		expect(() => htmlToMdast('<p>a</p>')).toThrow(/needs DOMParser/);
		// Options are checked before anything is parsed.
		expect(() => htmlToMarkdown('<p>a</p>', { bullet: '-', bulletOther: '-' })).toThrow(/must differ/);
		expect(htmlToMarkdown(paragraph)).toBe('a\n');
	} finally {
		vi.unstubAllGlobals();
	}
});

test("htmlToMarkdown from @picomark/browser/html ignores a base URL that isn't absolute", () => {
	expect(htmlToMarkdown('<base href="/docs/"><a href="x">x</a>')).toBe('[x](x)\n');
});

function htmlDocument(html: string): Document {
	return new DOMParser().parseFromString(html, 'text/html');
}

test('htmlToMarkdown writes cells and rows outside a table as paragraphs', () => {
	const html = '<table><tr><td>&lt;img src=x&gt;</td><td># h</td></tr></table>';
	const document = new DOMParser().parseFromString(html, 'text/html');
	const [first, second] = document.querySelectorAll('td');

	expect(htmlToMarkdown(first)).toBe('\\<img src=x>\n');
	expect(htmlToMarkdown(second)).toBe('\\# h\n');
	expect(htmlToMarkdown(document.querySelector('tr')!)).toBe('\\<img src=x>\n\n\\# h\n');
});

test('htmlToMarkdown from @picomark/browser/html throws on HTML that parses into much more than it has characters, as @picomark/node/html', () => {
	// The parser reopens the unclosed elements, with their attributes, in each paragraph. Larger inputs make the
	// browser's own parsing slow.
	for (const html of [
		Array.from({ length: 200 }, (_, i) => `<p><font color=${i}>x`).join(''),
		'<p><a href=' + 'x'.repeat(800) + '>x' + '<p>x'.repeat(800),
	]) {
		expect(() => htmlToMarkdown(html)).toThrow(new RangeError('picomark: the output would be too large'));
	}

	expect(htmlToMarkdown('<p>x'.repeat(10_000))).toBe(Array(10_000).fill('x').join('\n\n') + '\n');
});

test('htmlToMarkdown from @picomark/browser/html throws on HTML nested deeper than 512 levels, as @picomark/node/html', () => {
	// With html and body, 512 elements deep.
	expect(htmlToMarkdown('<div>'.repeat(510))).toBe('');
	expect(htmlToMarkdown('<div>'.repeat(510) + 'x')).toBe('x\n');
	expect(htmlToMarkdown('<div>'.repeat(509) + '<hr>')).toBe('***\n');
	// The conversion recurses; these use the most stack per level.
	expect(() => htmlToMarkdown('<dl><dd>'.repeat(255) + 'x')).not.toThrow();
	expect(() => htmlToMarkdown('<ul><li>'.repeat(255) + 'x')).not.toThrow();

	for (const html of ['<div>'.repeat(511), '<div>'.repeat(511) + 'x', '<div>'.repeat(510) + '<hr>']) {
		expect(() => htmlToMarkdown(html)).toThrow(
			new RangeError('picomark: the HTML is nested too deeply to convert'),
		);
	}

	// A DOM element passed on its own is the first level.
	const wrap = (child: Element) => {
		const div = document.createElement('div');

		div.append(child);

		return div;
	};

	let element = document.createElement('div');

	for (let level = 1; level < 512; level++) {
		element = wrap(element);
	}

	expect(htmlToMarkdown(element)).toBe('');
	expect(() => htmlToMarkdown(wrap(element))).toThrow(RangeError);
	// Chromium takes more than 10 seconds to parse 50,000 of these on CI.
	expect(() => htmlToMarkdown('<div><span>'.repeat(5000) + 'x')).toThrow(RangeError);
});

test('htmlToMarkdown from @picomark/browser/html bounds the output from a DOM node by what it reads from it', () => {
	// In a fragment, which converts like a document, the link is copied around each div, with its URL.
	const link = (n: number) => {
		const fragment = document.createDocumentFragment();
		const a = document.createElement('a');

		a.setAttribute('href', '/' + 'u'.repeat(n));

		for (let i = 0; i < n; i++) {
			const div = document.createElement('div');

			div.textContent = 'x'.repeat(100);
			a.append(div);
		}

		fragment.append(a);

		return fragment;
	};

	// 1.4 MB of copied URLs for 120 KB read.
	expect(htmlToMarkdown(link(1200))).toContain(`[${'x'.repeat(100)}](/${'u'.repeat(1200)})`);
	expect(() => htmlToMarkdown(link(4000))).toThrow(new RangeError('picomark: the output would be too large'));
});

test('htmlToMdast from @picomark/browser/html counts what a noscript in the page parses into as parsed HTML', () => {
	// The parser reopens the link, with its URL, in each paragraph: n² characters.
	const noscript = (n: number) => {
		const div = document.createElement('div');
		const element = document.createElement('noscript');

		element.textContent = '<p><a href=' + 'c'.repeat(n) + '>x' + '<p>x'.repeat(n);
		div.append(element);

		return div;
	};

	expect(htmlToMdast(noscript(100)).children).toHaveLength(101);
	expect(() => htmlToMdast(noscript(3000))).toThrow(new RangeError('picomark: the output would be too large'));
});

test.each<[string, () => Node]>([
	['attributes', () => Object.assign(document.createElement('span'), { title: 'y'.repeat(100_000) })],
	['element names', () => document.createElement('x-' + 'y'.repeat(100_000))],
	['noscript text', () => Object.assign(document.createElement('noscript'), { textContent: 'y'.repeat(100_000) })],
])('htmlToMdast from @picomark/browser/html counts what it reads from a DOM node toward the budget: %s', (_, extra) => {
	// 2 MB of empty cells pad the short rows. A fragment of the page, so that the noscript holds text.
	const table = () =>
		document
			.createRange()
			.createContextualFragment('<table><tr>' + '<td>x'.repeat(1000) + '<tr><td>x'.repeat(200) + '</table>');
	const withExtra = table();

	withExtra.append(extra());

	expect(() => htmlToMdast(table())).toThrow(new RangeError('picomark: the output would be too large'));
	expect(htmlToMdast(withExtra).children[0].type).toBe('table');
});

test('htmlToMdast from @picomark/browser/html puts the content of a table row without its table in a cell', () => {
	const row = document.createElement('tr');

	row.append('a');

	expect(htmlToMdast(row).children).toMatchObject([
		{ type: 'tableRow', children: [{ type: 'tableCell', children: [{ type: 'text', value: 'a' }] }] },
	]);
});

test('htmlToMarkdown from @picomark/browser/html counts each DOM node it reads as input, even an empty one', () => {
	const fragment = document.createDocumentFragment();

	// 1.25 MB of Markdown.
	for (let i = 0; i < 250_000; i++) {
		fragment.append(document.createElement('hr'));
	}

	expect(htmlToMarkdown(fragment)).toHaveLength(1_249_999);
});

// The column of each cell as the browser lays it out, from where it starts in a table of fixed-width columns.
function renderedColumns(html: string): string[] {
	const container = document.createElement('div');
	const style = 'table-layout: fixed; border-spacing: 0; width: 400px';

	container.innerHTML = html.replace(
		'<table>',
		`<table style="${style}"><colgroup>${'<col width=10>'.repeat(40)}</colgroup>`,
	);
	document.body.append(container);

	const table = container.querySelector('table')!.getBoundingClientRect().left;
	const columns = [...container.querySelectorAll('td, th')].map(
		(cell) => cell.textContent + Math.round((cell.getBoundingClientRect().left - table) / 10),
	);

	container.remove();

	return columns.sort();
}

function convertedColumns(html: string): string[] {
	const [table] = htmlToMdast(html).children;

	return table
		.children!.flatMap((row) =>
			row.children!.flatMap((cell, column) => cell.children!.map((child) => String(child.value) + column)),
		)
		.sort();
}

test.each([
	'<table><tr><td>A<td rowspan=3>B<tr><td rowspan=2>C<td>D<tr><td>E<td>F</table>',
	'<table><tr><td>A<td>B<td rowspan=2>C<td>F<tr><td colspan=2>D<td>E</table>',
	// A shorter row span inside a longer one.
	'<table><tr><td>A<td rowspan=5>B<tr><td colspan=2 rowspan=2>C<tr><td>X<tr><td>D<td>E</table>',
	// Row spans end with their row group, and 0 reaches its end.
	'<table><thead><tr><th rowspan=2>A<th>B</thead><tbody><tr><td>C<td>D</tbody></table>',
	'<table><tbody><tr><td rowspan=0>A<td>B<tr><td>C<tr><td>D</tbody><tbody><tr><td>E<td>F</tbody></table>',
	'<table><tfoot><tr><td rowspan=3>A<td>B</tfoot><tbody><tr><td>C<td>D</tbody></table>',
	// Spans parse as HTML's non-negative integers: only a real 0 reaches the end of the group.
	'<table><tr><td rowspan=" ">A<td>B<tr><td>C<td>D<tr><td rowspan="1e2">E<td>F<tr><td>G<td>H</table>',
	'<table><tr><td rowspan=" 0x">A<td colspan="2.9">B<td>C<tr><td>D<td>E<tr><td rowspan=-1>F<td>G</table>',
])(
	'htmlToMdast from @picomark/browser/html places cells that span rows in the columns the browser renders them in: %s',
	(html) => {
		expect(convertedColumns(html)).toStrictEqual(renderedColumns(html));
	},
);

test('htmlToMarkdown from @picomark/browser/html reads forms whose controls shadow the DOM properties it reads', () => {
	// A form's controls are properties of the form, ahead of its own, so `form.nextSibling` can be a control.
	const names = ['nodeType', 'firstChild', 'nextSibling', 'parentNode', 'localName', 'namespaceURI', 'attributes'];
	const html =
		'<p>before</p><form>' +
		names.map((name) => `<button name=${name}>${name}</button>`).join(' ') +
		'</form><form data-mdast=ignore><button name=attributes>ignored</button></form><p>after</p>';
	const markdown = 'before\n\n' + names.join(' ') + '\n\nafter\n';

	expect(htmlToMarkdown(html)).toBe(markdown);
	expect(htmlToMarkdown(document.createRange().createContextualFragment(html))).toBe(markdown);
});

test('htmlToMarkdown from @picomark/browser/html reads noscripts in documents whose named elements shadow their properties', () => {
	// In a parsed string, which has no scripting, a noscript holds markup, here escaped: a named image doesn't make it
	// look like a page's.
	const noscript = '<noscript>&lt;a href="https://evil.example/"&gt;click&lt;/a&gt;</noscript>';

	expect(htmlToMarkdown('<img name=defaultView>' + noscript)).toBe(htmlToMarkdown('<img>' + noscript));
	expect(htmlToMarkdown('<img>' + noscript)).toContain('\\<a href=');

	// In the page, its text parses into a document whose `body` a named form shadows.
	const div = document.createElement('div');
	const element = document.createElement('noscript');

	element.textContent = '<form name=body><input name=childNodes><input name=firstChild></form><p>kept</p>';
	div.append(element);
	expect(htmlToMarkdown(div)).toBe('kept\n');
});

test.each(['http://www.w3.org/2000/svg', 'http://www.w3.org/1998/Math/MathML'])(
	'htmlToMarkdown from @picomark/browser/html reads a noscript of %s as text',
	(namespace) => {
		const noscript = document.createElementNS(namespace, 'noscript');

		noscript.textContent = '<a href="https://evil.example/">click</a>';
		expect(htmlToMarkdown(noscript)).toContain('\\<a href=');
	},
);
