import { PRIVATE_SERVER_FEATURES, ServerConfig, ServerFeatures } from '../common/server-config'
import { JsonLocalStorageValue } from './local-storage'
import { baseUrl } from './network/server-base-url'

const FALLBACK_SERVER_CONFIG: ServerConfig = {
  publicAssetsUrl: 'https://cdn.shieldbattery.net/public/',
  graphqlOrigin: 'https://gql.shieldbattery.net/',
}

const localStorageKey = IS_ELECTRON ? `${baseUrl}~serverConfig` : 'serverConfig'
const serverConfig = new JsonLocalStorageValue<ServerConfig>(localStorageKey)

// A packaged client can connect to an older private server without feature flags.
const defaultFeatures: Readonly<ServerFeatures> =
  IS_ELECTRON && import.meta.env.PROD
    ? PRIVATE_SERVER_FEATURES
    : {
        emailDelivery: true,
        accountRecovery: true,
        imageUploads: true,
        rankedPlay: true,
        externalConnections: true,
      }

let features: Readonly<ServerFeatures> | undefined

export function getServerFeatures(): Readonly<ServerFeatures> {
  return (features ??= getServerConfig().features ?? defaultFeatures)
}

export function setServerConfig(config: ServerConfig) {
  features = config.features ?? defaultFeatures
  serverConfig.setValue(config)
}

export function getServerConfig(): ServerConfig {
  return serverConfig.getValue() ?? FALLBACK_SERVER_CONFIG
}
