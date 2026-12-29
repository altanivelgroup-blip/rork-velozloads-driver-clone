// Draft integration checkpoint. Explicit entry avoids importing any legacy
// Expo Router route, operational provider, or background location task.
import { registerRootComponent } from 'expo';
import ConnectionApp from './hauldirect/ConnectionApp';

registerRootComponent(ConnectionApp);
