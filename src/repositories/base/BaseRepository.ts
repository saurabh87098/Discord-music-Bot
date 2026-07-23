import { DatabaseError, NotFoundError } from '@domain/errors/AppError.js';
import type { IRepository } from '@domain/interfaces/IRepository.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { PrismaClient } from '@prisma/client';

/**
 * Abstract base repository providing common CRUD operations via Prisma.
 *
 * Concrete repositories extend this class and provide:
 * 1. The Prisma delegate (e.g., prisma.guild)
 * 2. Domain-specific query methods
 *
 * @template TEntity  - Domain entity type (pure TypeScript)
 * @template TPrisma  - Prisma model type
 * @template ID       - Primary key type (default: string)
 */
export abstract class BaseRepository<TEntity, TPrisma, ID = string> implements IRepository<
  TEntity,
  ID
> {
  protected readonly logger = LoggerFactory.getLogger(this.constructor.name);

  constructor(protected readonly prisma: PrismaClient) {}

  /**
   * Return the name of the resource (used in error messages).
   * @example return 'Guild'
   */
  protected abstract get resourceName(): string;

  /**
   * Map a Prisma model to the domain entity.
   * Ensures the domain layer stays Prisma-free.
   */
  protected abstract toDomain(prismaModel: TPrisma): TEntity;

  /**
   * Return the Prisma delegate for this model.
   * @example return this.prisma.guild
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  protected abstract get delegate(): any;

  // ── IRepository Implementation ────────────────────────────────────────────

  async findById(id: ID): Promise<TEntity | null> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const result = await this.delegate.findUnique({ where: { id } });
      return result ? this.toDomain(result as TPrisma) : null;
    } catch (err) {
      throw new DatabaseError(`Failed to find ${this.resourceName} by id`, err);
    }
  }

  async findAll(where?: Partial<TEntity>): Promise<TEntity[]> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const results = await this.delegate.findMany({ where });
      return (results as TPrisma[]).map((r) => this.toDomain(r));
    } catch (err) {
      throw new DatabaseError(`Failed to find all ${this.resourceName}s`, err);
    }
  }

  async create(data: Omit<TEntity, 'id' | 'createdAt' | 'updatedAt'>): Promise<TEntity> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const result = await this.delegate.create({ data });
      return this.toDomain(result as TPrisma);
    } catch (err) {
      throw new DatabaseError(`Failed to create ${this.resourceName}`, err);
    }
  }

  async update(
    id: ID,
    data: Partial<Omit<TEntity, 'id' | 'createdAt' | 'updatedAt'>>,
  ): Promise<TEntity> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const result = await this.delegate.update({ where: { id }, data });
      return this.toDomain(result as TPrisma);
    } catch (err) {
      throw new DatabaseError(`Failed to update ${this.resourceName} with id ${id}`, err);
    }
  }

  async delete(id: ID): Promise<TEntity> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const result = await this.delegate.delete({ where: { id } });
      return this.toDomain(result as TPrisma);
    } catch (err) {
      throw new DatabaseError(`Failed to delete ${this.resourceName} with id ${id}`, err);
    }
  }

  async exists(id: ID): Promise<boolean> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const count = await this.delegate.count({ where: { id } });
      return (count as number) > 0;
    } catch (err) {
      throw new DatabaseError(`Failed to check existence of ${this.resourceName}`, err);
    }
  }

  /**
   * Convenience: find by ID or throw NotFoundError.
   */
  async findByIdOrThrow(id: ID): Promise<TEntity> {
    const entity = await this.findById(id);
    if (!entity) throw new NotFoundError(this.resourceName, String(id));
    return entity;
  }
}
