/** A Person (GLOSSARY.md): a human who signs into chub with their GitHub account. */
export interface Person {
  /** chub's own id. */
  id: string;
  githubUserId: number;
  login: string;
  name: string | null;
  avatarUrl: string;
}

/** What GitHub says about the person signing in. */
export type GithubProfile = Omit<Person, "id">;

/** `GET /v1/me`'s body. */
export function toMeBody(person: Person): {
  github_user_id: number;
  login: string;
  name: string | null;
  avatar_url: string;
} {
  return { github_user_id: person.githubUserId, login: person.login, name: person.name, avatar_url: person.avatarUrl };
}
