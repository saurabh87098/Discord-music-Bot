/**
 * Base marker interface for all application services.
 * Services encapsulate business logic and coordinate between
 * repositories and external systems.
 */
export interface IService {
  /**
   * Optional lifecycle hook called during application startup.
   * Use this for service-level initialization (e.g., cache warm-up).
   */
  initialize?(): Promise<void>;

  /**
   * Optional lifecycle hook called during graceful shutdown.
   */
  destroy?(): Promise<void>;
}
