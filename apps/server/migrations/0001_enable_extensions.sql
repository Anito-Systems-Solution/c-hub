-- pgvector for embeddings and pg_trgm for fuzzy text search; later milestones' indexes rely on both.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
