import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Host } from '../types';

const HOSTS_KEY = 'hosts';
const tokenKey = (id: string) => `host_token_${id}`;

export async function listHosts(): Promise<Host[]> {
  const raw = await AsyncStorage.getItem(HOSTS_KEY);
  return raw ? JSON.parse(raw) : [];
}

export async function addHost(host: Host, token: string) {
  const hosts = await listHosts();
  await AsyncStorage.setItem(HOSTS_KEY, JSON.stringify([...hosts.filter(h => h.id !== host.id), host]));
  await SecureStore.setItemAsync(tokenKey(host.id), token);
}

export async function renameHost(id: string, name: string) {
  const hosts = await listHosts();
  await AsyncStorage.setItem(HOSTS_KEY, JSON.stringify(hosts.map(h => (h.id === id ? { ...h, name } : h))));
}

export async function removeHost(id: string) {
  const hosts = await listHosts();
  await AsyncStorage.setItem(HOSTS_KEY, JSON.stringify(hosts.filter(h => h.id !== id)));
  await SecureStore.deleteItemAsync(tokenKey(id));
}

export const getToken = (id: string) => SecureStore.getItemAsync(tokenKey(id));
