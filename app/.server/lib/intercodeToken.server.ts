/**
 * Revokes a token at Intercode. Nothing here uses the tokens after reading the profile, so there's no reason to leave
 * them valid. A failure is only logged: it mustn't stop someone signing in.
 */
export async function revokeIntercodeToken(
  token: string,
  tokenTypeHint: 'access_token' | 'refresh_token',
  { intercodeUrl, clientId, clientSecret }: { intercodeUrl: string; clientId: string; clientSecret: string },
) {
  try {
    const response = await fetch(new URL('/oauth/revoke', intercodeUrl), {
      method: 'POST',
      body: new URLSearchParams({
        token,
        token_type_hint: tokenTypeHint,
        client_id: clientId,
        client_secret: clientSecret,
      }),
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error(`Intercode answered ${response.status}`);
  } catch (error) {
    console.error("Couldn't revoke the Intercode token", error);
  }
}
