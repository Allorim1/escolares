import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../shared/data-access/auth.service';

@Component({
  selector: 'app-panel',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './panel.html',
  styleUrls: ['./panel.css'],
})
export default class Panel {
  private authService = inject(AuthService);
  private router = inject(Router);

  user = this.authService.user;

  displayName = computed(() => {
    const u = this.user();
    return u?.nombreCompleto?.trim() || u?.username || 'Mi cuenta';
  });

  email = computed(() => this.user()?.email || '');

  initial = computed(() => {
    const name = this.displayName().trim();
    return name ? name.charAt(0).toUpperCase() : 'U';
  });

  logout() {
    this.authService.logout();
    this.router.navigate(['/']);
  }
}
