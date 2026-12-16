using UnityEngine;

namespace CarSimulator
{
    public sealed class TrafficVisualMotion : MonoBehaviour
    {
        public TrafficVehicle vehicle;
        public Transform modelRoot, rider;
        public Transform[] wheels;
        [Min(.05f)] public float radius = .35f;
        Vector3 previousPosition;
        float previousHeading, bank, roll;

        void OnEnable()
        {
            previousPosition = transform.position;
            previousHeading = transform.eulerAngles.y;
        }

        void LateUpdate()
        {
            float heading = transform.eulerAngles.y;
            var movement = transform.position - previousPosition;
            float turn = Mathf.DeltaAngle(previousHeading, heading);
            previousPosition = transform.position;
            previousHeading = heading;
            if (!modelRoot || !vehicle || vehicle.Broken) return;
            if (movement.sqrMagnitude > 9) { bank = 0; turn = 0; }
            else roll = Mathf.Repeat(roll + Vector3.Dot(movement, transform.forward) / radius * Mathf.Rad2Deg, 360);
            foreach (var wheel in wheels)
                if (wheel) wheel.localRotation = Quaternion.Euler(roll, 0, 0);
            if (!rider) return;
            float yawRate = turn / Mathf.Max(Time.deltaTime, .01f);
            bank = Mathf.MoveTowards(bank, Mathf.Clamp(-yawRate * .21f, -17, 17), Time.deltaTime * 65);
            modelRoot.localRotation = Quaternion.Euler(0, 0, bank);
        }
    }
}
