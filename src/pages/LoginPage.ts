import { BasePage } from './BasePage';

export class LoginPage extends BasePage {
  readonly loginButton = this.page.getByTestId('login-button');
  readonly error = this.page.getByTestId('error');
  private readonly username = this.page.getByTestId('username');
  private readonly password = this.page.getByTestId('password');

  async open() {
    await this.goto('/');
  }

  async login(user: string, pass: string) {
    await this.username.fill(user);
    await this.password.fill(pass);
    await this.loginButton.click();
  }
}
