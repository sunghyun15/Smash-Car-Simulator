using UnityEngine;

namespace CarSimulator
{
    [DisallowMultipleComponent]
    public sealed class DestructibleProp : MonoBehaviour
    {
        [Tooltip("기물 종류별 공통 설정입니다. 이 기물만 다르게 설정하려면 별도 Prop Definition 에셋을 지정하세요.")]
        public PropDefinition definition;
        [Tooltip("개별 기물의 외형·충돌은 이 루트 아래에서 편집합니다.")]
        public Transform visualRoot;
        public bool Broken { get; private set; }

        Vector3 spawnPosition, spawnScale;
        Quaternion spawnRotation;
        Rigidbody body;
        Collider[] colliders;
        float cooldown;
        bool CanBreak => definition && !definition.indestructible && !definition.building;

        void Awake()
        {
            spawnPosition = transform.position;
            spawnRotation = transform.rotation;
            spawnScale = transform.localScale;
            body = GetComponent<Rigidbody>();
            colliders = GetComponentsInChildren<Collider>();
            if (!definition) return;
            if (body) body.mass = definition.mass;
            if (definition.visualOverride && TryGetComponent<ReplaceableVisual>(out var replace))
            {
                replace.replacementPrefab = definition.visualOverride;
                replace.localOffset = definition.visualOffset;
                replace.localEulerAngles = definition.visualEulerAngles;
                replace.localScale = definition.visualScale;
                replace.Apply();
            }
        }

        void OnCollisionEnter(Collision collision) => HitCar(collision);

        void OnCollisionStay(Collision collision)
        {
            if (Time.time >= cooldown) HitCar(collision);
        }

        void HitCar(Collision collision)
        {
            if (!collision.rigidbody || !collision.rigidbody.TryGetComponent<PlayerCar>(out var car)) return;
            var normal = VehicleImpact.NormalTowards(collision, transform.position, car.transform.position);
            if (TryVehicleImpact(car, normal) && !definition.explosive)
                car.KeepMomentum(1 - Mathf.Min(.2f, definition.mass / (definition.mass + 650) * .32f));
        }

        public bool TryVehicleImpact(PlayerCar car, Vector3 contactNormal)
        {
            if (!CanBreak || Broken || Time.time < cooldown || !car.CanDrive) return false;
            var relative = car.IncomingVelocity - (body ? body.linearVelocity : Vector3.zero);
            if (!VehicleImpact.TryMeasure(relative, contactNormal, out float speed, out var direction)
                || speed * 3.6f < definition.minimumImpactKmh) return false;
            return TrySmash(speed, direction);
        }

        public void Smash(float speed, Vector3 direction) => TrySmash(speed, direction);

        bool TrySmash(float speed, Vector3 direction)
        {
            if (!CanBreak || Broken || Time.time < cooldown) return false;
            var game = GameController.Instance;
            if (game && !game.player.CanDrive) return false;
            cooldown = Time.time + .9f;
            if (game) game.Award(this);

            if (!definition.explosive && definition.physicsToy && !ShattersAt(speed))
            {
                PushToy(speed, direction);
                EngineAudio.PlayImpact(transform.position, speed);
                return true;
            }

            Broken = true;
            foreach (var collider in colliders) collider.enabled = false;
            if (body)
            {
                body.isKinematic = true;
                body.detectCollisions = false;
            }
            DebrisPool.Emit(visualRoot ? visualRoot : transform, definition.mass, definition.maximumFragments, speed, direction);
            if (visualRoot) visualRoot.gameObject.SetActive(false);
            else foreach (var renderer in GetComponentsInChildren<Renderer>(true)) renderer.enabled = false;
            EngineAudio.PlayImpact(transform.position, speed);
            if (definition.explosive) DebrisPool.Explode(transform.position, definition.explosionRadius, definition.explosionStrength);
            if (definition.kind == "hydrant") WaterJet.Emit(transform.position, 4);
            return true;
        }

        bool ShattersAt(float speed) => speed > 8 && definition.kind is "crate" or "bench" or "cart" or "trashCan";

        void PushToy(float speed, Vector3 direction)
        {
            if (!body || body.isKinematic) return;
            float weight = Mathf.Max(.8f, Mathf.Sqrt(definition.mass / 14));
            var velocity = body.linearVelocity;
            var target = direction * Mathf.Min(23, speed * .86f / weight);
            velocity.x = Mathf.Lerp(velocity.x, target.x, .55f);
            velocity.z = Mathf.Lerp(velocity.z, target.z, .55f);
            velocity.y = Mathf.Max(velocity.y, Mathf.Min(5, Mathf.Max(0, speed - 5) * .18f / weight));
            body.linearVelocity = velocity;
            body.angularVelocity = Random.insideUnitSphere * Mathf.Min(7, speed * .38f / weight);
        }

        public void ResetProp()
        {
            if (!CanBreak || colliders == null) return;
            Broken = false;
            cooldown = 0;
            transform.SetPositionAndRotation(spawnPosition, spawnRotation);
            transform.localScale = spawnScale;
            if (visualRoot) visualRoot.gameObject.SetActive(true);
            else foreach (var renderer in GetComponentsInChildren<Renderer>(true)) renderer.enabled = true;
            foreach (var collider in colliders) collider.enabled = true;
            if (!body) return;
            body.isKinematic = !definition.physicsToy;
            body.detectCollisions = true;
            if (!body.isKinematic)
            {
                body.linearVelocity = Vector3.zero;
                body.angularVelocity = Vector3.zero;
            }
        }
    }
}
