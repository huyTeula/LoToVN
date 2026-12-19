export { USE_MOCK, ServiceError } from './apiClient';
export { authService, type IAuthService } from './authService';
export { roomService, type IRoomService } from './roomService';
export { gameService, type IGameService } from './gameService';
export { profileService, type IProfileService } from './profileService';
export { leaderboardService, type ILeaderboardService } from './leaderboardService';
export { adminService, type IAdminService } from './adminService';
export {
  gameHub,
  type IGameHubClient,
  type GameHubHandlers,
  type NumberCalledEvent,
  type PlayerKinhFailedEvent,
} from './gameHub';
export {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  isFirebaseConfigured,
  getFirebaseAnonAuthStatus,
} from './firebase';
