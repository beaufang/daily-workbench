import type { FeatureHost, RegisterFeature } from '../feature-api';
import { registerCapture } from './capture';
const features:RegisterFeature[]=[registerCapture];
export function registerFeatures(host:FeatureHost){for(const register of features)register(host);}
