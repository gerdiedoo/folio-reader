const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');
module.exports = config => withAndroidManifest(config, config => {
  const activity = AndroidConfig.Manifest.getMainActivityOrThrow(config.modResults);
  const filters = activity['intent-filter'] ||= [];
  for (const action of ['VIEW', 'SEND']) {
    if (filters.some(filter => filter.action?.some(item => item.$?.['android:name'] === `android.intent.action.${action}`) && filter.data?.some(item => item.$?.['android:mimeType'] === 'application/epub+zip'))) continue;
    filters.push({
      action: [{ $: { 'android:name': `android.intent.action.${action}` } }],
      category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      data: [...(action === 'VIEW' ? [{ $: { 'android:scheme': 'content' } }] : []),
        ...(action === 'VIEW' ? ['application/epub+zip'] : ['application/epub+zip', 'application/octet-stream', 'application/zip']).map(mime => ({ $: { 'android:mimeType': mime } }))],
    });
  }
  return config;
});
