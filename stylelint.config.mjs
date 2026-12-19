import browserFeatures from 'stylelint-no-unsupported-browser-features';

export default {
  plugins: [browserFeatures],
  rules: {
    'declaration-block-no-duplicate-properties': true,
    'declaration-no-important': [true, { severity: 'warning' }],
    'selector-pseudo-class-disallowed-list': [['has'], { severity: 'warning' }],
    'plugin/no-unsupported-browser-features': [[true], { browsers: ['chrome 126'], severity: 'warning' }],
  },
};
