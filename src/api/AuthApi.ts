import { ApiClient } from './ApiClient';

export class AuthApi {
  constructor(private readonly client: ApiClient) {}

  login(username: string, password: string) {
    return this.client.post('/api/auth/login', { data: { username, password } });
  }

  me(token?: string) {
    return this.client.get('/api/auth/me', token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  }
}
