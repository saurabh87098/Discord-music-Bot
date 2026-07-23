/**
 * Base application error class.
 * All domain and application errors extend this class.
 *
 * Following RFC 7807 (Problem Details for HTTP APIs) conventions for
 * structured error information, adapted for Discord bot context.
 */
export class AppError extends Error {
  /** Machine-readable error code for programmatic handling */
  public readonly code: string;

  /** Whether this error should be exposed to the Discord user */
  public isOperational: boolean;

  /** Optional additional context for debugging */
  public readonly context: Record<string, unknown> | undefined;

  constructor(
    message: string,
    code: string,
    isOperational = true,
    context?: Record<string, unknown>,
  ) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.isOperational = isOperational;
    this.context = context;

    // Maintain proper prototype chain
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }
}

// ── Specific Error Types ──────────────────────────────────────

/**
 * Thrown when a requested resource does not exist.
 */
export class NotFoundError extends AppError {
  constructor(resource: string, identifier?: string) {
    super(
      identifier
        ? `${resource} with identifier '${identifier}' was not found.`
        : `${resource} was not found.`,
      'NOT_FOUND',
    );
  }
}

/**
 * Thrown when user input fails validation.
 */
export class ValidationError extends AppError {
  constructor(message: string, context?: Record<string, unknown>) {
    super(message, 'VALIDATION_ERROR', true, context);
  }
}

/**
 * Thrown when a database operation fails.
 */
export class DatabaseError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(message, 'DATABASE_ERROR', false, {
      cause: cause instanceof Error ? cause.message : String(cause),
    });
  }
}

/**
 * Thrown when a Discord API operation fails.
 */
export class DiscordApiError extends AppError {
  constructor(message: string, context?: Record<string, unknown>) {
    super(message, 'DISCORD_API_ERROR', true, context);
  }
}

/**
 * Thrown when an operation is not permitted.
 */
export class PermissionError extends AppError {
  constructor(message = 'You do not have permission to use this command.') {
    super(message, 'PERMISSION_DENIED', true);
  }
}

/**
 * Thrown when a cache operation fails.
 */
export class CacheError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(message, 'CACHE_ERROR', false, {
      cause: cause instanceof Error ? cause.message : String(cause),
    });
  }
}

/**
 * Thrown when the bot is in an invalid state for the requested operation.
 */
export class StateError extends AppError {
  constructor(message: string) {
    super(message, 'INVALID_STATE', true);
  }
}
