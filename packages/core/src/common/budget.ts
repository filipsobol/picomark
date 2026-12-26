// What one call may build and write, from the size of its input: the Markdown or HTML, plus what plugins add; for DOM
// nodes, a character per node and attribute plus the characters read from them. Tree nodes and their strings, and the
// elements and nodes that output gets without input for them, spend from `left`. Output strings are measured as they
// grow, so no input can make output grow faster than itself.
const BASE = 1_000_000;
const REPEAT_PER_CHARACTER = 20;
// Real documents write at most about 70 times their size (footnote back-references).
const OUTPUT_PER_CHARACTER = 128;
// Below V8's longest string (2 ** 29 - 24), so that repeated content throws picomark's error first. A single write of more
// than the 37 million characters in between can still throw V8's own.
const MAX_OUTPUT = 500_000_000;

// What a tree node, an element that the HTML parser makes (twice, see `spendElement`) or a node that hast output gets
// without input for it, such as an empty cell that pads a table row, spends: about 350 bytes as a parse5 element or tree
// node, against 20 bytes per character of input.
export const ELEMENT_COST = 10;

export class Budget {
	size: number = 0;
	left: number = BASE;
	// What aligned tables may take, apart from `left`: `left` holds what the whole input allows before writing starts, so
	// earlier tables could otherwise spend what later content needs.
	alignLeft: number = BASE;

	constructor(size: number) {
		this.grow(size);
	}

	// Content of `n` characters was added to the input, of which `size` count toward the output limit.
	grow(n: number, size: number = n): void {
		this.size += size;
		this.left += REPEAT_PER_CHARACTER * n;
		this.alignLeft += REPEAT_PER_CHARACTER * n;
	}

	// A negative or NaN charge would refill or disable the budget, so it throws too.
	spend(n: number): void {
		if (!(n >= 0 && n <= this.left)) {
			throw tooLarge();
		}

		this.left -= n;
	}

	// Throws if `length` characters of output are more than the input allows. Loops check their output at their head
	// when one iteration can write more than a constant times what it reads: a reference writes the destination and
	// title of its definition again, a short table row the cells it lacks, a line the prefixes of the containers around
	// it.
	fit(length: number): void {
		if (length > Math.min(BASE + OUTPUT_PER_CHARACTER * this.size, MAX_OUTPUT)) {
			throw tooLarge();
		}
	}

	check(output: string): string {
		this.fit(output.length);

		return output;
	}
}

// Whether an aligned table may take `n` characters.
export function spendAlignment(budget: Budget, n: number): boolean {
	if (n > budget.alignLeft) {
		return false;
	}

	budget.alignLeft -= n;

	return true;
}

// An element parsed from HTML with `attributes` characters of attribute names and values: twice a tree node's cost,
// which halves the memory that hostile HTML takes before it throws. That keeps parsing to about an element or two
// attribute characters per character of HTML. Attributes don't cost double, so a page that is mostly a `data:` URL
// still fits. Real pages and the test fixtures come to at most 0.67 elements and attribute characters per
// character of HTML. Parsers reopen unclosed formatting elements with their attributes in each new paragraph or
// cell, so a few kilobytes of `<p><font color=1>x<p><font color=2>x…` would make millions of elements, below the
// depth limit too, and `<p><a href="…long…">x<p>x<p>x…` would write the long URL for each.
export function spendElement(budget: Budget, attributes: number): void {
	budget.spend(ELEMENT_COST * (2 + attributes));
}

function tooLarge(): RangeError {
	return new RangeError('picomark: the output would be too large');
}
