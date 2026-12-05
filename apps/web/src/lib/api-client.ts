import axios from 'axios';
import { webEnv } from './env';

export const apiClient = axios.create({
  baseURL: webEnv.PARCEL_API_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});
