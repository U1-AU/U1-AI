import { createContext, useContext } from 'react';
import type { DeviceFitContext } from '../../shared/deviceFit';

export const DeviceFitProvider=createContext<DeviceFitContext|undefined>(undefined);
export const useDeviceFitContext=()=>useContext(DeviceFitProvider);
