import { app } from 'electron'
import { join } from 'node:path'
import type { DevInstanceIdentity } from './profile-startup/dev-instance-identity'

// The packaged version is stamped by electron-builder.plus.cjs. Ignore inherited shell variables.
export function isPlusBuild(): boolean {
  return app.isPackaged && /^\d+\.\d+\.\d+-plus(?:\.\d+)?$/.test(app.getVersion())
}

export function configurePlusBuild(identity: DevInstanceIdentity): void {
  if (!isPlusBuild()) {
    return
  }
  app.setPath('userData', join(app.getPath('appData'), 'orca-plus'))
  identity.name = 'Orca Plus'
  identity.appName = 'Orca Plus'
  identity.appUserModelId = 'com.iguochan.orca.plus'
}
