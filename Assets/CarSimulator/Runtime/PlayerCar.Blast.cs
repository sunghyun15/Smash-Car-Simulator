using UnityEngine;

namespace CarSimulator
{
    public sealed partial class PlayerCar
    {
        float blastControlUntil;

        internal void ApplyExplosion(Vector3 origin, float radius, float strength)
        {
            if (!body || body.isKinematic || radius <= 0 || strength <= 0) return;
            var center = body.worldCenterOfMass;
            var delta = center - origin;
            float power = strength * (1 - Mathf.Clamp01(delta.magnitude / radius));
            if (power <= .1f) return;

            var away = Vector3.ProjectOnPlane(delta, Vector3.up);
            var rotation = body.rotation;
            var facing = rotation * Vector3.forward;
            away = away.sqrMagnitude > .015f ? away.normalized : -Vector3.ProjectOnPlane(facing, Vector3.up).normalized;
            var right = rotation * Vector3.right;
            var blastSide = -away;
            float onSide = Vector3.Dot(blastSide, right);
            float onNose = Vector3.Dot(blastSide, facing);
            var impactPoint = center + right * (onSide * hull.size.x * .32f)
                + facing * (onNose * hull.size.z * .25f) - rotation * Vector3.up * .13f;
            var kick = away * Mathf.Min(11, power * .63f) + Vector3.up * Mathf.Min(9, power * .55f);
            body.AddForceAtPosition(kick, impactPoint, ForceMode.VelocityChange);

            if (power < 2.5f) return;
            blastControlUntil = Time.time + Mathf.Lerp(.16f, .39f, Mathf.Clamp01(power / 15));
            Grounded = wasGrounded = rampAssisted = false;
            Slide = brakeLoad = landingTime = 0;
            airTime = 0;
            airVelocity = Vector3.ProjectOnPlane(body.linearVelocity + kick, Vector3.up);
            System.Array.Clear(previousSupport, 0, previousSupport.Length);
            SetBoosting(false);
        }

        bool CarryBlastMomentum()
        {
            if (Time.time >= blastControlUntil) return false;
            Grounded = wasGrounded = false;
            airVelocity = Vector3.ProjectOnPlane(body.linearVelocity, Vector3.up);
            airTime += Time.fixedDeltaTime;
            jump = false;
            return true;
        }
    }
}
