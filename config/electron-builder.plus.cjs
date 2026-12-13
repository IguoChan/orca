const { dirname, join } = require('node:path')
const base = require('./electron-builder.config.cjs')
const { version } = require('../package.json')

const tag = process.env.PLUS_TAG ?? `v${version}-plus`
if (!/^v\d+\.\d+\.\d+-plus(?:\.[1-9]\d*)?$/.test(tag) || !tag.startsWith(`v${version}-plus`)) {
  throw new Error(`Expected v${version}-plus or v${version}-plus.N`)
}
if (process.platform !== 'darwin' || process.arch !== 'arm64' || base.forceCodeSigning) {
  throw new Error('Orca Plus requires a local Apple silicon build without upstream release flags')
}

const productName = 'Orca Plus'
module.exports = {
  ...base,
  appId: 'com.iguochan.orca.plus',
  productName,
  protocols: [{ name: productName, schemes: ['orca-plus'] }],
  extraMetadata: {
    ...base.extraMetadata,
    name: 'orca-plus',
    productName,
    version: tag.slice(1)
  },
  publish: null,
  electronDist: join(dirname(require.resolve('electron/package.json')), 'dist'),
  mac: {
    ...base.mac,
    identity: null,
    extraResources: [...base.mac.extraResources, { from: 'LICENSE', to: 'LICENSE-orca.txt' }]
  }
}
