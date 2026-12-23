const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

const STYLE = { name: 'AvidoTextView', parent: 'Widget.AppCompat.TextView' };

// TextView clips its drawing to the measured text box, which cuts glyphs that reach past it: descenders
// under a tight line height, italic overhangs and trailing letters with negative tracking. A shadow layer
// widens that clip on all four sides. This one has zero alpha, so nothing extra is painted and layout does
// not change. The colour must not be plain 0: TextView would ignore the shadow.
const ITEMS = {
  'android:shadowColor': '#00FFFFFF',
  'android:shadowRadius': '64', // Pixels, more than the widest overhang of the largest text.
};

module.exports = function withUnclippedText(config) {
  return withAndroidStyles(config, (cfg) => {
    let xml = cfg.modResults;
    for (const [name, value] of Object.entries(ITEMS)) {
      xml = AndroidConfig.Styles.assignStylesValue(xml, { add: true, name, value, parent: STYLE });
    }
    cfg.modResults = AndroidConfig.Styles.assignStylesValue(xml, {
      add: true,
      name: 'android:textViewStyle',
      value: `@style/${STYLE.name}`,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
    });
    return cfg;
  });
};
