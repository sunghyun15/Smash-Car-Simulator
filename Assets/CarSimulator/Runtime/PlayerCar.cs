using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;

namespace CarSimulator
{
    [RequireComponent(typeof(Rigidbody), typeof(BoxCollider))]
    public sealed partial class PlayerCar : MonoBehaviour
    {
        public VehicleTuning tuning;
        public Transform visualRoot;
        public Transform[] wheels = new Transform[4];
        public TrailRenderer[] boosterTrails;
        [HideInInspector] public Rigidbody body;

        public bool Grounded { get; private set; }
        public bool Boosting { get; private set; }
        public bool BoosterRecharging { get; private set; }
        public float SpeedKmh => body ? new Vector2(body.linearVelocity.x, body.linearVelocity.z).magnitude * 3.6f : 0;
        public float Booster { get; private set; }
        public float Slide { get; private set; }
        public Vector3 IncomingVelocity { get; private set; }
        public bool ControlsLocked { get; set; } = true;
        public bool AnyDrivingInput { get; private set; }
        public bool IsOverturned => Vector3.Dot(transform.up, Vector3.up) < .34f;
        public bool CanDrive => !ControlsLocked && !IsOverturned && !IsRecovering && !(damage && damage.Wrecked);
        PlayerVehicleDamage damage;

        const float BoosterRearmFraction = 1f / 3f;
        const float TreadClearance = .008f;
        const int GroundMask = ~((1 << 8) | (1 << 9) | (1 << 10));
        readonly RaycastHit[] rayHits = new RaycastHit[16];
        readonly float[] supportHeights = new float[4];
        readonly bool[] previousSupport = new bool[4];
        BoxCollider hull;
        Vector3[] wheelMounts;
        float[] treadRadii;
        bool rampAssisted;
        float steer, brakeLoad, landingTime, airTime, wheelSpin, throttle;
        bool wasGrounded, jump, brake, booster;
        Vector3 airVelocity, normal = Vector3.up, lastGroundPosition;
        Quaternion lastGroundRotation;

        void Awake()
        {
            body = GetComponent<Rigidbody>();
            damage = GetComponent<PlayerVehicleDamage>();
            hull = GetComponent<BoxCollider>();
            float clearance = Mathf.Min(tuning.curbChassisClearance, tuning.chassisSize.y * .45f);
            hull.size = tuning.chassisSize - Vector3.up * clearance;
            hull.center += Vector3.up * (clearance * .5f);
            body.mass = tuning.mass;
            body.centerOfMass = new Vector3(0, -.2f, 0);
            body.interpolation = RigidbodyInterpolation.Interpolate;
            body.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;
            body.maxAngularVelocity = 8;
            body.maxDepenetrationVelocity = 4;
            lastGroundPosition = transform.position;
            lastGroundRotation = transform.rotation;
            Booster = tuning.boosterCapacity;
            if (tuning.visualOverride && TryGetComponent<ReplaceableVisual>(out var replace))
            {
                replace.replacementPrefab = tuning.visualOverride;
                replace.localOffset = tuning.visualOffset;
                replace.localEulerAngles = tuning.visualEulerAngles;
                replace.localScale = tuning.visualScale;
                replace.Apply();
            }
            CacheWheelGeometry();
        }

        void Update()
        {
            var keyboard = Keyboard.current;
            if (keyboard == null)
            {
                AnyDrivingInput = false;
                ClearDriveInput();
                return;
            }
            bool up = keyboard.upArrowKey.isPressed;
            bool down = keyboard.downArrowKey.isPressed;
            bool left = keyboard.leftArrowKey.isPressed;
            bool right = keyboard.rightArrowKey.isPressed;
            bool shift = keyboard.leftShiftKey.isPressed || keyboard.rightShiftKey.isPressed;
            bool ctrl = keyboard.leftCtrlKey.isPressed || keyboard.rightCtrlKey.isPressed;
            AnyDrivingInput = up || down || left || right || shift || ctrl || keyboard.spaceKey.isPressed;
            if (!CanDrive)
            {
                ClearDriveInput();
                return;
            }
            throttle = (up ? 1 : 0) - (down ? 1 : 0);
            steer = Mathf.MoveTowards(steer, (right ? 1 : 0) - (left ? 1 : 0), Time.deltaTime * 8);
            brake = shift;
            booster = ctrl;
            jump |= keyboard.spaceKey.wasPressedThisFrame;
        }

        void FixedUpdate()
        {
            IncomingVelocity = body.linearVelocity;
            if (ControlsLocked)
            {
                ClearRecovery();
                rampAssisted = false;
                SetBoosting(false);
                return;
            }
            if (damage && damage.Wrecked)
            {
                SetBoosting(false);
                Grounded = wasGrounded = false;
                return;
            }
            if (transform.position.y < -8)
            {
                Teleport(lastGroundPosition, lastGroundRotation);
                return;
            }
            if (CarryBlastMomentum()) return;
            if (UpdateRecovery(Time.fixedDeltaTime)) return;
            if (IsOverturned)
            {
                rampAssisted = false;
                ClearDriveInput();
                SetBoosting(false);
                Grounded = wasGrounded = false;
                Slide = brakeLoad = landingTime = 0;
                airTime = 0;
                airVelocity = Vector3.zero;
                Array.Clear(previousSupport, 0, previousSupport.Length);
                return;
            }

            float dt = Time.fixedDeltaTime;
            var forward = Vector3.ProjectOnPlane(transform.forward, Vector3.up).normalized;
            var right = Vector3.Cross(Vector3.up, forward);
            var velocity = body.linearVelocity;
            var flat = Vector3.ProjectOnPlane(velocity, Vector3.up);
            float speed = flat.magnitude;
            float along = Vector3.Dot(flat, forward);
            float lateral = Vector3.Dot(flat, right);
            SampleSuspension(dt, out int contacts, out var groundNormal);
            Grounded = contacts >= 2;
            if (Grounded)
            {
                lastGroundPosition = transform.position + Vector3.up * .25f;
                lastGroundRotation = Quaternion.Euler(0, transform.eulerAngles.y, 0);
                normal = Vector3.Slerp(normal, groundNormal, dt * 8);
                if (!wasGrounded)
                {
                    landingTime = tuning.landingGripRecovery;
                    var retained = Vector3.ProjectOnPlane(airVelocity, Vector3.up);
                    if (airTime > .12f && retained.magnitude > flat.magnitude * 1.25f)
                        flat = retained * .94f;
                }
                airTime = 0;
            }
            else
            {
                airTime += dt;
                airVelocity = flat;
                normal = Vector3.Slerp(normal, Vector3.up, dt * 2);
            }
            landingTime = Mathf.Max(0, landingTime - dt);

            brakeLoad = Mathf.MoveTowards(brakeLoad, brake ? 1 : 0, dt * (brake ? 9 : 2.5f));
            float slip = Mathf.Abs(Mathf.Atan2(lateral, Mathf.Abs(along) + 1));
            Slide = Mathf.Clamp01(slip * 1.8f + brakeLoad * Mathf.Clamp01(speed / 10));
            var angular = body.angularVelocity;
            if (Grounded)
            {
                float traction = Mathf.Lerp(tuning.normalGrip, tuning.driftingGrip, Mathf.Max(brakeLoad * tuning.brakeGripLoss, Slide * .6f));
                if (landingTime > 0)
                    traction = Mathf.Min(traction, Mathf.Lerp(tuning.normalGrip, 1, landingTime / tuning.landingGripRecovery));
                float newLateral = lateral * Mathf.Exp(-traction * dt);
                flat += right * (newLateral - lateral);
                angular.y = steer * tuning.turnRate * Mathf.Clamp01(speed / 4) * Mathf.Lerp(1, 1.18f, brakeLoad) * (along < -.5f ? -1 : 1);
                body.angularVelocity = angular;
                var tilt = Vector3.ProjectOnPlane(angular, Vector3.up);
                body.AddTorque(Vector3.Cross(transform.up, normal) * tuning.uprightStrength - tilt * tuning.tiltDamping, ForceMode.Acceleration);
                float loss = tuning.rollingResistance + (brake ? tuning.braking + tuning.driftDeceleration * Slide : 0);
                flat = Vector3.MoveTowards(flat, Vector3.zero, loss * dt);
            }
            else
            {
                angular.y = Mathf.Lerp(angular.y, steer * tuning.turnRate * .7f, dt * 5);
                body.angularVelocity = angular;
            }

            SetBoosting(booster && throttle > 0 && Booster > 0 && !BoosterRecharging && Grounded);
            float max = (Boosting ? tuning.boosterMaximumSpeedKmh : tuning.maximumSpeedKmh) / 3.6f;
            if (throttle < 0 && along < 0) max = tuning.reverseMaximumSpeedKmh / 3.6f;
            float acceleration = (Boosting ? tuning.boosterAcceleration : tuning.acceleration) * (Grounded ? 1 : .12f);
            if (throttle != 0 && flat.magnitude < max) flat += forward * throttle * acceleration * dt;
            if (flat.magnitude > max + 1) flat = Vector3.MoveTowards(flat, flat.normalized * max, dt * 4);
            float verticalSpeed = velocity.y;
            if (Grounded && !jump)
                verticalSpeed = FollowUphill(flat, velocity.y, dt);
            else
                rampAssisted = false;
            wasGrounded = Grounded;
            body.linearVelocity = new Vector3(flat.x, verticalSpeed, flat.z);
            if (jump && Grounded)
            {
                body.linearVelocity = new Vector3(flat.x, tuning.jumpVelocity, flat.z);
                Grounded = false;
                airTime = .01f;
            }
            jump = false;
            bool race = GameController.Instance && GameController.Instance.RaceRunning;
            if (Boosting)
            {
                Booster = Mathf.Max(0, Booster - tuning.boosterDrainPerSecond * dt);
                if (Booster <= 0)
                {
                    BoosterRecharging = true;
                    SetBoosting(false);
                }
            }
            else if (!race)
                Refill(tuning.boosterRefillPerSecond * dt);
            wheelSpin += along / tuning.wheelRadius * Mathf.Rad2Deg * dt;
        }

        float FollowUphill(Vector3 flat, float verticalSpeed, float dt)
        {
            bool continued = rampAssisted;
            rampAssisted = false;
            float speed = flat.magnitude;
            if (speed * 3.6f < tuning.rampAssistMinSpeedKmh || (!wasGrounded && verticalSpeed < -2))
                return verticalSpeed;

            var travel = flat / speed;
            float depth = hull.size.z * .5f * Mathf.Abs(Vector3.Dot(travel, transform.forward)) +
                hull.size.x * .5f * Mathf.Abs(Vector3.Dot(travel, transform.right));
            var probe = hull.transform.TransformPoint(hull.center) + travel * depth;
            float lookDistance = Mathf.Clamp(speed * dt, .34f, 1.3f);
            float originHeight = body.position.y + Mathf.Max(.65f, tuning.suspensionTravel);
            var top = new Vector3(probe.x, originHeight, probe.z);
            float reach = originHeight - body.position.y + tuning.wheelRadius + tuning.suspensionTravel + .4f;
            if (!TryGetRoadContact(top, reach, out var near) ||
                !TryGetRoadContact(top + travel * (lookDistance * .5f), reach, out var middle) ||
                !TryGetRoadContact(top + travel * lookDistance, reach, out var far))
                return verticalSpeed;

            float grade = (far.point.y - near.point.y) / lookDistance;
            float normalGrade = -Vector3.Dot(far.normal, travel) / Mathf.Max(.5f, far.normal.y);
            float middleGrade = -Vector3.Dot(middle.normal, travel) / Mathf.Max(.5f, middle.normal.y);
            float minimum = tuning.rampAssistMinGrade;
            // A curb or platform lip is a step, not a continuous climbing surface.
            if (grade < minimum || grade > .8f || normalGrade < minimum || middleGrade < minimum * .7f ||
                Mathf.Abs(grade - (normalGrade + middleGrade) * .5f) > .19f)
                return verticalSpeed;

            float bottom = probe.y - hull.size.y * .5f * transform.up.y;
            float clearance = bottom - near.point.y;
            if (clearance > tuning.wheelRadius || clearance < -.19f || (verticalSpeed > 4 && !continued))
                return verticalSpeed;

            rampAssisted = true;
            float targetSpeed = Mathf.Min(speed * grade, tuning.rampMaximumRiseSpeed);
            // Feed forward the road's rise this physics step so the lower front corner
            // stays above the ramp before the suspension's spring has compressed.
            float minimumClearance = Mathf.Min(.15f, tuning.wheelRadius * .40f);
            float correction = Mathf.Clamp((minimumClearance - clearance) * 10, -3, 5);
            float required = Mathf.Clamp(targetSpeed + correction, 0, tuning.rampMaximumRiseSpeed);
            if (continued)
                verticalSpeed = Mathf.Min(verticalSpeed, required + 1.25f);
            return Mathf.Max(verticalSpeed, required);
        }

        void SampleSuspension(float dt, out int contacts, out Vector3 groundNormal)
        {
            contacts = 0;
            Vector3 normals = Vector3.zero;
            // Start above the suspension anchor so a compressed wheel still sees rising road.
            const float probeLift = .6f;
            float reach = tuning.wheelRadius + tuning.suspensionTravel + .28f + probeLift;
            for (int i = 0; i < 4; i++)
            {
                float x = (i % 2 == 0 ? -1 : 1) * tuning.chassisSize.x * .52f;
                float z = (i < 2 ? 1 : -1) * tuning.chassisSize.z * .34f;
                var anchor = body.position + body.rotation * new Vector3(x, .1f, z);
                if (TryGetRoadContact(anchor + Vector3.up * probeLift, reach, out var hit))
                {
                    contacts++;
                    normals += hit.normal;
                    float height = hit.point.y;
                    if (previousSupport[i] && Mathf.Abs(height - supportHeights[i]) <= tuning.curbBlendHeight)
                        height = Mathf.MoveTowards(supportHeights[i], height, tuning.curbClimbRate * dt);
                    supportHeights[i] = height;
                    previousSupport[i] = true;
                    float compression = tuning.wheelRadius + tuning.suspensionTravel + .1f - (anchor.y - height);
                    float verticalSpeed = body.GetPointVelocity(anchor).y;
                    float lift = Mathf.Clamp(compression * tuning.suspensionSpring - verticalSpeed * tuning.suspensionDamper, 0, 28);
                    var applicationPoint = Vector3.Lerp(body.worldCenterOfMass, anchor, .38f);
                    body.AddForceAtPosition(Vector3.up * (lift * body.mass * .25f), applicationPoint, ForceMode.Force);
                }
                else
                    previousSupport[i] = false;

            }
            groundNormal = contacts == 0 ? Vector3.up : normals.normalized;
        }

        void CacheWheelGeometry()
        {
            wheelMounts = new Vector3[wheels.Length];
            treadRadii = new float[wheels.Length];
            var vertices = new List<Vector3>();
            for (int i = 0; i < wheels.Length; i++)
            {
                var wheel = wheels[i];
                if (!wheel) continue;
                wheelMounts[i] = transform.InverseTransformPoint(wheel.position);
                float radiusSquared = 0;
                foreach (var filter in wheel.GetComponentsInChildren<MeshFilter>())
                {
                    var mesh = filter.sharedMesh;
                    if (!mesh) continue;
                    var meshToWheel = wheel.worldToLocalMatrix * filter.transform.localToWorldMatrix;
                    if (!mesh.isReadable)
                    {
                        Vector3 extent = mesh.bounds.extents;
                        radiusSquared = Mathf.Max(radiusSquared, Mathf.Max(extent.y, extent.z) * Mathf.Max(extent.y, extent.z));
                        continue;
                    }
                    mesh.GetVertices(vertices);
                    foreach (var vertex in vertices)
                    {
                        var local = meshToWheel.MultiplyPoint3x4(vertex);
                        radiusSquared = Mathf.Max(radiusSquared, local.y * local.y + local.z * local.z);
                    }
                }
                float scale = Mathf.Max(Mathf.Abs(wheel.lossyScale.y), Mathf.Abs(wheel.lossyScale.z));
                treadRadii[i] = radiusSquared > 0 ? Mathf.Sqrt(radiusSquared) * scale : tuning.wheelRadius;
            }
        }

        void LateUpdate()
        {
            if (IsOverturned || (damage && damage.Wrecked)) return;
            for (int i = 0; i < wheels.Length; i++)
            {
                var wheel = wheels[i];
                if (!wheel || !wheel.gameObject.activeInHierarchy) continue;
                // Sample at the rendered, interpolated pose rather than the previous physics step.
                var mount = transform.TransformPoint(wheelMounts[i]);
                float radius = treadRadii[i];
                float droop = mount.y - tuning.suspensionTravel * .64f;
                var origin = mount + Vector3.up * (radius + tuning.suspensionTravel + .35f);
                float reach = origin.y - droop + TreadClearance;
                float distance = reach;
                int count = Physics.SphereCastNonAlloc(origin, radius, Vector3.down, rayHits, reach,
                    GroundMask, QueryTriggerInteraction.Ignore);
                for (int j = 0; j < count; j++)
                {
                    var hit = rayHits[j];
                    if (hit.collider.attachedRigidbody == body || hit.distance <= 0 || hit.normal.y < .35f)
                        continue;
                    distance = Mathf.Min(distance, hit.distance);
                }

                float height = origin.y - distance + TreadClearance;
                if (distance == reach && TryGetRoadContact(origin, reach + radius, out var ground))
                    height = Mathf.Max(height, ground.point.y + radius + TreadClearance);
                mount.y = height;
                wheel.SetPositionAndRotation(mount, wheel.parent.rotation * Quaternion.Euler(wheelSpin, i < 2 ? steer * 24 : 0, 0));
            }
        }

        bool TryGetRoadContact(Vector3 anchor, float reach, out RaycastHit closest)
        {
            closest = default;
            float distance = reach;
            int count = Physics.RaycastNonAlloc(anchor, Vector3.down, rayHits, reach, GroundMask, QueryTriggerInteraction.Ignore);
            for (int i = 0; i < count; i++)
            {
                var hit = rayHits[i];
                if (hit.collider.attachedRigidbody == body || hit.normal.y < .5f || hit.distance >= distance) continue;
                closest = hit;
                distance = hit.distance;
            }
            return closest.collider != null;
        }

        void ClearDriveInput()
        {
            throttle = steer = 0;
            brake = booster = jump = false;
        }

        void SetBoosting(bool active)
        {
            Boosting = active;
            foreach (var trail in boosterTrails ?? Array.Empty<TrailRenderer>())
                if (trail) trail.emitting = active;
        }

        public void Refill(float amount)
        {
            Booster = Mathf.Clamp(Booster + amount, 0, tuning.boosterCapacity);
            if (Booster >= tuning.boosterCapacity * BoosterRearmFraction)
                BoosterRecharging = false;
        }

        public void Teleport(Vector3 position, Quaternion rotation)
        {
            blastControlUntil = 0;
            if (damage) damage.ResetDamage(position, rotation);
            body.position = position;
            body.rotation = rotation;
            transform.SetPositionAndRotation(position, rotation);
            lastGroundPosition = position;
            lastGroundRotation = rotation;
            ClearRecovery();
            recoveryReadyTime = 0;
            var tireMarks = GetComponent<TireMarks>();
            foreach (var mark in tireMarks?.rearMarks ?? Array.Empty<TrailRenderer>())
                if (mark) mark.Clear();
            if (!body.isKinematic)
            {
                body.linearVelocity = Vector3.zero;
                body.angularVelocity = Vector3.zero;
            }
            airVelocity = IncomingVelocity = Vector3.zero;
            airTime = landingTime = brakeLoad = steer = 0;
            Grounded = wasGrounded = false;
            rampAssisted = false;
            normal = Vector3.up;
            Array.Clear(previousSupport, 0, previousSupport.Length);
            Booster = tuning.boosterCapacity;
            BoosterRecharging = false;
            SetBoosting(false);
            foreach (var trail in boosterTrails ?? Array.Empty<TrailRenderer>())
                if (trail) trail.Clear();
        }

        public void ReassembleAt(Vector3 position, Quaternion rotation)
        {
            float charge = Booster;
            bool recharging = BoosterRecharging;
            Teleport(position, rotation);
            Booster = charge;
            BoosterRecharging = recharging;
        }

        public void KeepMomentum(float retention)
        {
            if (Time.time < blastControlUntil) return;
            var velocity = body.linearVelocity;
            body.linearVelocity = new Vector3(IncomingVelocity.x * retention, velocity.y, IncomingVelocity.z * retention);
        }
    }
}
