using UnityEngine;

namespace CarSimulator
{
    [DefaultExecutionOrder(15)]
    [RequireComponent(typeof(PlayerCar))]
    public sealed class BumperSweep : MonoBehaviour
    {
        [Tooltip("타이어와 범퍼 너비에 맞춘 기물 충돌 여유")]
        [Range(0, .25f)] public float sideMargin = .09f;
        [Tooltip("낮은 기물이 차 밑으로 빠지지 않도록 검사 범위를 아래로 확장합니다.")]
        [Range(0, .6f)] public float lowPropReach = .28f;
        public LayerMask props = 1 << 9;
        readonly RaycastHit[] hits = new RaycastHit[12];
        PlayerCar car;

        void Awake() => car = GetComponent<PlayerCar>();

        void FixedUpdate()
        {
            if (!car.CanDrive || !car.Grounded) return;
            var speed = Vector3.ProjectOnPlane(car.IncomingVelocity, Vector3.up);
            if (speed.sqrMagnitude < 4) return;
            var direction = speed.normalized;
            var size = car.tuning.chassisSize;
            var center = transform.position - Vector3.up * (lowPropReach * .5f);
            var halfSize = new Vector3(size.x * .5f + sideMargin, (size.y + lowPropReach) * .5f, size.z * .46f);
            var yaw = Quaternion.Euler(0, transform.eulerAngles.y, 0);
            int count = Physics.BoxCastNonAlloc(center, halfSize, direction, hits, yaw, speed.magnitude * Time.fixedDeltaTime + .12f, props, QueryTriggerInteraction.Ignore);
            for (int i = 0; i < count; i++)
            {
                var hit = hits[i];
                var normal = hit.distance > 0 ? hit.normal : -direction;
                var prop = hit.collider.GetComponentInParent<DestructibleProp>();
                if (prop) prop.TryVehicleImpact(car, normal);
                else if (hit.collider.attachedRigidbody && hit.collider.attachedRigidbody.TryGetComponent<Pedestrian>(out var walker))
                    walker.TryVehicleImpact(car, normal);
                else if (hit.collider.attachedRigidbody && hit.collider.attachedRigidbody.TryGetComponent<TrafficVehicle>(out var traffic))
                    traffic.TryVehicleImpact(car, normal);
            }
        }
    }
}
