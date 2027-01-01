// The built-in rule misses ternaries inside objects, calls and other expressions.
function isNested(node) {
	for (let parent = node.parent; parent; parent = parent.parent) {
		switch (parent.type) {
			case 'ConditionalExpression':
				return true;
			case 'ArrowFunctionExpression':
			case 'FunctionExpression':
			case 'FunctionDeclaration':
				return false;
		}
	}

	return false;
}

export default {
	meta: { name: 'picomark' },
	rules: {
		'no-nested-ternary': {
			create(context) {
				return {
					ConditionalExpression(node) {
						if (isNested(node)) {
							context.report({
								node,
								message: 'Use an early return or a named value instead of nesting ternaries.',
							});
						}
					},
				};
			},
		},
	},
};
