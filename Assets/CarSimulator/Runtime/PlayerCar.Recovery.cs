using System;
using UnityEngine;

namespace CarSimulator
{
    public sealed partial class PlayerCar
    {
        const int RecoveryObstacleMask = ~((1 << 8) | (1 << 10));
        const float RecoveryDriveLock = .48f;
        readonly Vector2[] escapeDirections =
        {
            new Vector2(0, -1), new Vector2(-1, 0), new Vector2(1, 0),
            new Vector2(-.707f, -.707f), new Vector2(.707f, -.707f),
            new Vector2(-.707f, .707f), new Vector2(.707f, .707f), new Vector2(0, 1)
        };
        float recoveryElapsed, overturnedTime, stalledDriveTime, recoveryReadyTime;
        Quaternion recoveryUpright;
        public bool IsRecovering { get; private set; }

        bool UpdateRecovery(float dt)
        {
            if (!IsRecovering)
            {
                float verticalSpeed = Mathf.Abs(body.linearVelocity.y);
                bool overturned = IsOverturned && SpeedKmh < 7 && verticalSpeed < 1.5f && body.angularVelocity.sqrMagnitude < 9;
                bool stalled = !IsOverturned && !brake && !jump && Mathf.Abs(throttle) > .1f && SpeedKmh < 4.5f && verticalSpeed < 1.2f;
                bool nearFloor = (overturned || stalled) && IsNearRecoveryFloor();
                overturnedTime = overturned && nearFloor ? overturnedTime + dt : 0;
                stalledDriveTime = stalled && nearFloor && HasBlockedDrivePath() ? stalledDriveTime + dt : 0;

                if (Time.time < recoveryReadyTime ||
                    (overturnedTime < tuning.recoveryOverturnedSeconds && stalledDriveTime < tuning.recoveryStallSeconds))
                    return false;
                StartRecoveryHop();
                return true;
            }

            recoveryElapsed += dt;
            body.angularVelocity = Vector3.zero;
            var next = Quaternion.RotateTowards(body.rotation, recoveryUpright, 640 * dt);
            if (PoseClear(body.position, next)) body.MoveRotation(next);
            if (recoveryElapsed >= RecoveryDriveLock &&
                (Quaternion.Angle(body.rotation, recoveryUpright) < 5 || recoveryElapsed > .82f))
            {
                IsRecovering = false;
                return false;
            }
            return true;
        }

        bool IsNearRecoveryFloor() =>
            FindRecoveryFloor(body.position, out float floor) &&
            body.position.y - floor <= tuning.wheelRadius + tuning.suspensionTravel + .30f;

        bool HasBlockedDrivePath()
        {
            var direction = Vector3.ProjectOnPlane(body.rotation * Vector3.forward, Vector3.up).normalized * Mathf.Sign(throttle);
            var center = body.position + body.rotation * hull.center;
            var halfSize = hull.size * .48f;
            if (Physics.BoxCast(center, halfSize, direction, out var hit, body.rotation, .21f, RecoveryObstacleMask, QueryTriggerInteraction.Ignore)
                && -Vector3.Dot(hit.normal, direction) > .45f && Mathf.Abs(hit.normal.y) < .7f)
                return true;

            // A hull resting on an obstacle can strand the car with its wheels unloaded.
            return !Grounded && Physics.CheckBox(center - Vector3.up * .075f, halfSize,
                body.rotation, RecoveryObstacleMask, QueryTriggerInteraction.Ignore);
        }

        void StartRecoveryHop()
        {
            var origin = body.position;
            var forward = Vector3.ProjectOnPlane(body.rotation * Vector3.forward, Vector3.up);
            if (forward.sqrMagnitude < .08f) forward = lastGroundRotation * Vector3.forward;
            recoveryUpright = Quaternion.LookRotation(forward);
            var up = Vector3.up;
            float gravity = Mathf.Max(2, -Physics.gravity.y);
            float lift = tuning.recoveryHopSpeed;
            float height = lift * lift / (2 * gravity);
            // A low ceiling limits the hop, but still leaves room to turn the car upright.
            if (Physics.Raycast(origin, up, out var ceiling, height + .48f, RecoveryObstacleMask, QueryTriggerInteraction.Ignore))
            {
                height = Mathf.Max(.10f, ceiling.distance - .40f);
                lift = Mathf.Min(lift, Mathf.Sqrt(2 * gravity * height));
            }

            var escape = Vector3.zero;
            float best = float.NegativeInfinity;
            var reverse = throttle < -.1f ? Vector3.forward : Vector3.back;
            foreach (var d in escapeDirections)
            {
                var local = new Vector3(d.x, 0, d.y);
                var travel = recoveryUpright * local;
                var midpoint = origin + travel * .63f;
                var destination = origin + travel * 1.32f;
                if (!FindRecoveryFloor(destination, out float landingFloor)) continue;
                float ride = Mathf.Max(.43f, tuning.wheelRadius + tuning.suspensionTravel * .43f);
                float landingHeight = landingFloor + ride;
                if (landingHeight > origin.y + height || landingHeight < origin.y - .72f) continue;
                destination.y = landingHeight;
                midpoint.y = Mathf.Max(origin.y + height * .61f, landingHeight + .10f);
                if (!PoseClear(midpoint, recoveryUpright) || !PoseClear(destination, recoveryUpright)) continue;
                float score = Vector3.Dot(local, reverse) - Mathf.Abs(landingHeight - origin.y) * .45f;
                if (score <= best) continue;
                best = score;
                escape = travel;
            }

            IsRecovering = true;
            recoveryElapsed = overturnedTime = stalledDriveTime = 0;
            recoveryReadyTime = Time.time + tuning.recoveryCooldown;
            Grounded = wasGrounded = rampAssisted = false;
            Slide = brakeLoad = landingTime = airTime = 0;
            IncomingVelocity = airVelocity = Vector3.zero;
            Array.Clear(previousSupport, 0, previousSupport.Length);
            ClearDriveInput();
            SetBoosting(false);
            body.angularVelocity = Vector3.zero;
            body.linearVelocity = escape * tuning.recoveryPushSpeed + up * lift;
        }

        bool FindRecoveryFloor(Vector3 point, out float floor)
        {
            float range = tuning.wheelRadius + tuning.suspensionTravel + 1.6f;
            if (TryGetRoadContact(point + Vector3.up * .55f, range, out var hit))
            {
                floor = hit.point.y;
                return true;
            }
            floor = 0;
            return false;
        }

        bool PoseClear(Vector3 position, Quaternion rotation)
        {
            return !Physics.CheckBox(position + rotation * hull.center, hull.size * .46f,
                rotation, RecoveryObstacleMask, QueryTriggerInteraction.Ignore);
        }

        void ClearRecovery()
        {
            IsRecovering = false;
            recoveryElapsed = overturnedTime = stalledDriveTime = 0;
        }
    }
}
