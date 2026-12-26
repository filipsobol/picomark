import { expect, test } from 'vitest';
import { markdownToHtml, markdownToMdast } from '@picomark/node';
import { htmlToMarkdown } from '@picomark/node/html';
import { renderBoth } from './helpers.ts';

test('email literals inside brackets are linked unless the brackets become a link', () => {
	expect(renderBoth('[a@b.com]')).toBe('<p>[<a href="mailto:a@b.com">a@b.com</a>]</p>\n');
	expect(renderBoth('[r][a@b.cd]\n\n[r]: /r')).toBe('<p>[r][<a href="mailto:a@b.cd">a@b.cd</a>]</p>\n');
	expect(renderBoth('[[a@b.c] x](/u) y@z.w')).toBe(
		'<p><a href="/u">[a@b.c] x</a> <a href="mailto:y@z.w">y@z.w</a></p>\n',
	);
	// An unlinked literal is plain text again, merged with its neighbors.
	expect(markdownToMdast('[a x@b.c d](/u)').children[0]).toMatchObject({
		children: [{ type: 'link', children: [{ type: 'text', value: 'a x@b.c d' }] }],
	});
});

test('autolinks that start like a declaration or an instruction are links', () => {
	expect(renderBoth('See <!news@example.org>')).toBe(
		'<p>See <a href="mailto:!news@example.org">!news@example.org</a></p>\n',
	);
	expect(renderBoth('See <?news@example.org> *today* <?end?>')).toBe(
		'<p>See <a href="mailto:?news@example.org">?news@example.org</a> <em>today</em> &lt;?end?&gt;</p>\n',
	);
});

test('a code span after an unmatched longer backtick run is found, as in the spec', () => {
	expect(renderBoth('`` `x` `y`')).toBe('<p>`` <code>x</code> <code>y</code></p>\n');
});

test('`*` and `_` next to `~` open and close like in remark', () => {
	expect(renderBoth('a**~x**')).toBe('<p>a<strong>~x</strong></p>\n');
	expect(renderBoth('a*~x*')).toBe('<p>a<em>~x</em></p>\n');
	expect(renderBoth('**x~**a')).toBe('<p><strong>x~</strong>a</p>\n');
	expect(renderBoth('a_~x_')).toBe('<p>a_~x_</p>\n');
	expect(markdownToHtml('a**~x**', { gfm: false })).toBe('<p>a**~x**</p>\n');
	// Tildes pair only with tildes of the same length. Overlapping spans pair by what closes first, unlike in remark.
	expect(renderBoth('b~*~*~_')).toBe('<p>b~<em>~</em>~_</p>\n');
	expect(renderBoth('*a* ~~b *c~~ d*')).toBe('<p><em>a</em> <del>b *c</del> d*</p>\n');
	expect(renderBoth('**a** ~~2*3~~ 4*5')).toBe('<p><strong>a</strong> <del>2*3</del> 4*5</p>\n');
	expect(renderBoth('~_~_aa ~_~')).toBe('<p><del>_</del><em>aa ~</em>~</p>\n');
	expect(renderBoth('~**a~~*')).toBe('<p>~**a~~*</p>\n');
	expect(renderBoth('~a ~~b~')).toBe('<p><del>a ~~b</del></p>\n');
	expect(renderBoth('~*a~~*')).toBe('<p>~<em>a~~</em></p>\n');
	expect(renderBoth('~**_*_*')).toBe('<p>~**<em>*</em>*</p>\n');
	expect(renderBoth('_ ~a*b~c*')).toBe('<p>_ <del>a*b</del>c*</p>\n');
	expect(renderBoth('~a*b~c*')).toBe('<p><del>a*b</del>c*</p>\n');
	expect(renderBoth('[_ ~a*b~c*](u)')).toBe('<p><a href="u">_ <del>a*b</del>c*</a></p>\n');
	expect(renderBoth('*a ~b* c~')).toBe('<p><em>a ~b</em> c~</p>\n');
	// The closing run's two matches have the strikethrough's between them.
	expect(markdownToMdast('**~~old~~ *new***').children[0].children![0].position?.end.offset).toBe(17);
});

test('Unicode space separators keep `*` and `_` from opening and closing, like in remark', () => {
	for (const code of [0xa0, 0x1680, 0x2000, 0x2005, 0x200a, 0x202f, 0x205f, 0x3000]) {
		const space = String.fromCodePoint(code);

		expect(renderBoth(`*${space}a* _a${space}_`), code.toString(16)).toBe(`<p>*${space}a* _a${space}_</p>\n`);
	}

	// A zero-width space isn't a space separator.
	expect(renderBoth('*\u200Ba*')).toBe('<p><em>\u200Ba</em></p>\n');
});

test('the scanner finds special characters between non-ASCII ones, with and without GFM', () => {
	// `Ī`, `Į`, `ĺ`, `ś`, `Ŝ`, `Š`, `ŀ` and `ž` share the low byte of `*`, `.`, `:`, `[`, `\\`, `` ` ``, `@` and `~`.
	const input = 'ä*ö*ü 😀`x`😀 [é](/u) Ī Į ĺ ś Ŝ Š ŀ ž ＊a＊ www.ä.com a@b.cd ~~ß~~';
	const html = '<p>ä<em>ö</em>ü 😀<code>x</code>😀 <a href="/u">é</a> Ī Į ĺ ś Ŝ Š ŀ ž ＊a＊ ';

	expect(renderBoth(input)).toBe(
		html + '<a href="http://www.%C3%A4.com">www.ä.com</a> <a href="mailto:a@b.cd">a@b.cd</a> <del>ß</del></p>\n',
	);
	expect(renderBoth(input, { gfm: false })).toBe(html + 'www.ä.com a@b.cd ~~ß~~</p>\n');
});

test('literal autolinks', () => {
	expect(renderBoth('www.a.com/\0x')).toBe('<p><a href="http://www.a.com/%EF%BF%BDx">www.a.com/�x</a></p>\n');
	expect(renderBoth('http://-a.b http://.a.b')).toBe('<p>http://-a.b http://.a.b</p>\n');
	// As the spec says, an underscore in the last two segments of a domain prevents a link, also after non-ASCII
	// characters (cmark-gfm stops checking at the first one).
	expect(renderBoth('www.a.bä_;ä http://aä_b.c_d http://a.ä_a www.a😀_b.c www.ä\uD800_b.c http://ä_b.c.d')).toBe(
		'<p>www.a.bä_;ä http://aä_b.c_d http://a.ä_a www.a😀_b.c www.ä\uD800_b.c ' +
			'<a href="http://%C3%A4_b.c.d">http://ä_b.c.d</a></p>\n',
	);
	expect(renderBoth('www.😀_b.c.d')).toBe('<p><a href="http://www.%F0%9F%98%80_b.c.d">www.😀_b.c.d</a></p>\n');
});

test('escapes and character references can be part of an email literal, as on GitHub and in remark', () => {
	expect(renderBoth('<foo\\+@bar.example.com> x a\\+b c&#43;@d.ef \\+@a.bc')).toBe(
		'<p>&lt;<a href="mailto:foo+@bar.example.com">foo+@bar.example.com</a>&gt; x a+b ' +
			'<a href="mailto:c+@d.ef">c+@d.ef</a> <a href="mailto:+@a.bc">+@a.bc</a></p>\n',
	);
	// The local part can't be empty.
	expect(renderBoth('\\+ @a.bc')).toBe('<p>+ @a.bc</p>\n');
	expect(renderBoth('[a\\+b@c.de](/u)')).toBe('<p><a href="/u">a+b@c.de</a></p>\n');
});

test('email literals bind tighter than emphasis, except for `_` runs around them that pair up', () => {
	// A `_` run after the domain ends it if it closes emphasis; one that stays text makes the domain invalid.
	expect(renderBoth('_a@c.de_ __a@c.de__ a@c.de_')).toBe(
		'<p><em><a href="mailto:a@c.de">a@c.de</a></em> <strong><a href="mailto:a@c.de">a@c.de</a></strong> a@c.de_</p>\n',
	);
	expect(renderBoth('_a@b.co_- ~a@b.c_~x~')).toBe(
		'<p><em><a href="mailto:a@b.co">a@b.co</a></em>- ~a@b.c_<del>x</del></p>\n',
	);
	// A run before the local part joins it if it stays text.
	expect(renderBoth('x _b@c.de')).toBe('<p>x <a href="mailto:_b@c.de">_b@c.de</a></p>\n');
	expect(renderBoth('_a_-x@b.co')).toBe('<p><em>a</em>-x@b.co</p>\n');
	expect(renderBoth('_a_\\_@b.co')).toBe('<p><a href="mailto:_a__@b.co">_a__@b.co</a></p>\n');
	expect(renderBoth('_a@b.co is mine_')).toBe('<p><em><a href="mailto:a@b.co">a@b.co</a> is mine</em></p>\n');
	// Runs inside the local part are part of it, also escaped.
	expect(renderBoth('_by jane_ john_@b.co first\\_last@b.co _a\\_b@c.de')).toBe(
		'<p><em>by jane</em> <a href="mailto:john_@b.co">john_@b.co</a> <a href="mailto:first_last@b.co">first_last@b.co</a> ' +
			'<a href="mailto:_a_b@c.de">_a_b@c.de</a></p>\n',
	);
	expect(renderBoth('a\\_b john\\_@b.co')).toBe('<p>a_b <a href="mailto:john_@b.co">john_@b.co</a></p>\n');
	// In a domain, a `_` run only joins words.
	expect(renderBoth('a@b_c.de')).toBe('<p><a href="mailto:a@b_c.de">a@b_c.de</a></p>\n');
	expect(renderBoth('_x b@c_-d.de_')).toBe('<p><em>x b@c</em>-d.de_</p>\n');
});

test('every email literal and the text around it have positions', () => {
	// The source of each node inside the paragraph, outer nodes first.
	const sources = (markdown: string) => {
		const nodes = [...markdownToMdast(markdown).children[0].children!];

		for (const node of nodes) {
			nodes.push(...(node.children ?? []));
		}

		return nodes.map(({ position }) => markdown.slice(position!.start.offset, position!.end.offset));
	};

	expect(sources('[a@b.com]')).toStrictEqual(['[', 'a@b.com', ']', 'a@b.com']);
	expect(sources('a\\+b@c.de y')).toStrictEqual(['a\\+b@c.de', ' y', 'a\\+b@c.de']);
	expect(sources('x _b@c.de')).toStrictEqual(['x ', '_b@c.de', '_b@c.de']);
	expect(sources('_a@c.de_')).toStrictEqual(['_a@c.de_', 'a@c.de', 'a@c.de']);
	expect(sources('b@c.de+x@y.zz')).toStrictEqual(['b@c.de', '+x@y.zz', 'b@c.de', '+x@y.zz']);
});

test("an email literal isn't linked if a `_` in its local part could be emphasis, which would give a wrong address", () => {
	expect(renderBoth('_thanks_@jane.doe')).toBe('<p><em>thanks</em>@jane.doe</p>\n');
	expect(renderBoth('_thank you_@jane.doe')).toBe('<p><em>thank you</em>@jane.doe</p>\n');
	expect(renderBoth('_x a_@b.co y_')).toBe('<p><em>x a</em>@b.co y_</p>\n');
	expect(renderBoth('_hi jane@_work.now_')).toBe('<p>_hi jane@<em>work.now</em></p>\n');
	expect(renderBoth('_see --_me@x.co_')).toBe('<p>_see --<em>me@x.co</em></p>\n');
	expect(renderBoth('a._b@c.de')).toBe('<p>a._b@c.de</p>\n');
	// Nor is one whose local part is only a run, which is more likely a mention.
	expect(renderBoth('_@jane.doe is in_ _@c.de')).toBe('<p><em>@jane.doe is in</em> _@c.de</p>\n');
});

test("an escaped or encoded `@` doesn't anchor an email literal, like micromark", () => {
	expect(renderBoth('a&#64;b.cd a\\@b.cd mailto:a&#64;b.cd a&#64;b@c.de')).toBe(
		'<p>a@b.cd a@b.cd mailto:a@b.cd a@<a href="mailto:b@c.de">b@c.de</a></p>\n',
	);
	// So the escape that `htmlToMarkdown` writes keeps text from becoming a link.
	expect(renderBoth(htmlToMarkdown('<p>contact a@b.co now</p>'))).toBe('<p>contact a@b.co now</p>\n');

	// Also after an escaped character, and every `@` of a run.
	for (const text of ['_@b.co', 'a_@b.co', '__@x.co', 'a@b@c.co', '+@a@b.coa.co']) {
		expect(markdownToHtml(htmlToMarkdown(`<p>${text}</p>`)), text).toBe(`<p>${text}</p>\n`);
	}
});

test('`mailto:` and `xmpp:` join an email literal unless a character that can be in an email comes before them', () => {
	expect(renderBoth('(mailto:a@b.cd) xmailto:a@b.cd xmpp:a@b.cd/r@s.t.')).toBe(
		'<p>(<a href="mailto:a@b.cd">mailto:a@b.cd</a>) xmailto:<a href="mailto:a@b.cd">a@b.cd</a> ' +
			'<a href="xmpp:a@b.cd/r@s.t">xmpp:a@b.cd/r@s.t</a>.</p>\n',
	);
	expect(renderBoth('x.mailto:a@b.cd _mailto:a@b.cd')).toBe(
		'<p>x.mailto:<a href="mailto:a@b.cd">a@b.cd</a> _mailto:<a href="mailto:a@b.cd">a@b.cd</a></p>\n',
	);

	// Only after `xmpp:`, an email literal takes a resource.
	for (let offset = 0; offset <= 6; offset++) {
		expect(renderBoth(','.repeat(offset) + 'a@b.co/x')).toBe(
			`<p>${','.repeat(offset)}<a href="mailto:a@b.co">a@b.co</a>/x</p>\n`,
		);
	}

	// A `/` without a resource stays text, as after a `mailto:` literal in the spec.
	expect(renderBoth('xmpp:a@b.cd/ xmpp:a@b.cd/.')).toBe(
		'<p><a href="xmpp:a@b.cd">xmpp:a@b.cd</a>/ <a href="xmpp:a@b.cd">xmpp:a@b.cd</a>/.</p>\n',
	);
});

test('numeric character references to NUL and surrogates decode to U+FFFD, and to other controls as they are', () => {
	expect(renderBoth('&#0;&#xD800;&#xDFFF;')).toBe('<p>\uFFFD\uFFFD\uFFFD</p>\n');
	expect(renderBoth('&#128;&#x7F;&#xFFFF;&#1;&#9;&#xFDD0;&#x1FFFE;&#xA0;')).toBe(
		'<p>\x80\x7F\uFFFF\x01\t\uFDD0\u{1FFFE}\xA0</p>\n',
	);
});

test.each([
	// What an unclosed construct scanned ahead for stays in its paragraph.
	['a `b\n\nc `d` e', '<p>a `b</p>\n<p>c <code>d</code> e</p>\n'],
	['x <!-- a\n\ny <!-- b --> c', '<p>x &lt;!-- a</p>\n<p>y <!-- b --> c</p>\n'],
	['[www.a.com\n\n[x](y)', '<p>[<a href="http://www.a.com">www.a.com</a></p>\n<p><a href="y">x</a></p>\n'],
	['a@b.com_\n\n[x](y)_', '<p>a@b.com_</p>\n<p><a href="y">x</a>_</p>\n'],
	[
		'[www.a.com]\n\n[www.a.com/b]',
		'<p>[<a href="http://www.a.com">www.a.com</a>]</p>\n<p>[<a href="http://www.a.com/b">www.a.com/b</a>]</p>\n',
	],
	['[www.a.com [b](c)', '<p>[<a href="http://www.a.com">www.a.com</a> <a href="c">b</a></p>\n'],
	['a \t\nb', '<p>a\nb</p>\n'],
])('inline content after unclosed constructs: %j', (markdown, html) => {
	expect(renderBoth(markdown, { allowDangerousHtml: true })).toBe(html);
});
