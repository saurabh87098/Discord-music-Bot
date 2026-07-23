/**
 * Generic repository interface following the Repository pattern.
 * The domain layer defines this contract; infrastructure implements it.
 *
 * @template T  - The domain entity type
 * @template ID - The primary key type (default: string)
 */
export interface IRepository<T, ID = string> {
  /**
   * Find a single entity by its primary key.
   * Returns null if not found.
   */
  findById(id: ID): Promise<T | null>;

  /**
   * Find all entities, optionally filtered by a partial entity shape.
   */
  findAll(where?: Partial<T>): Promise<T[]>;

  /**
   * Create a new entity and return the persisted result.
   */
  create(data: Omit<T, 'id' | 'createdAt' | 'updatedAt'>): Promise<T>;

  /**
   * Update an existing entity by ID.
   * Returns the updated entity.
   */
  update(id: ID, data: Partial<Omit<T, 'id' | 'createdAt' | 'updatedAt'>>): Promise<T>;

  /**
   * Hard-delete an entity by ID.
   * Returns the deleted entity.
   */
  delete(id: ID): Promise<T>;

  /**
   * Check whether an entity with the given ID exists.
   */
  exists(id: ID): Promise<boolean>;
}
