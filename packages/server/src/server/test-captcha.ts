import { createChallenge, solveChallenge } from "altcha-lib/v1";

/** 测试专用：用给定密钥签发并解出一个可用的 ALTCHA payload（一次性）。 */
export async function solveCaptchaPayload(secret = "test-secret:captcha"): Promise<string> {
    const challenge = await createChallenge({ algorithm: "SHA-256", hmacKey: secret, maxNumber: 20_000 });
    const { promise } = solveChallenge(challenge.challenge, challenge.salt, challenge.algorithm, challenge.maxnumber);
    const solution = await promise;
    if (!solution) throw new Error("challenge not solved");
    return Buffer.from(JSON.stringify({
        algorithm: challenge.algorithm,
        challenge: challenge.challenge,
        number: solution.number,
        salt: challenge.salt,
        signature: challenge.signature,
    })).toString("base64");
}
