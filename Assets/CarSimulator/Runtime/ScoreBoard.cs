using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace CarSimulator
{
    public sealed class ScoreBoard : MonoBehaviour
    {
        public TextMesh records;

        public void SetRecords(IReadOnlyList<LocalRecord> rows, ChallengeKind kind)
        {
            var text = new StringBuilder();
            for (int i = 0; i < Mathf.Min(5, rows.Count); i++)
            {
                var row = rows[i];
                var value = kind == ChallengeKind.TimeAttack ? WorldHud.FormatTime(row.time) : row.score.ToString("N0");
                text.AppendLine($"{i + 1:00}  {row.name}   {value}");
            }
            records.text = text.Length == 0 ? "—" : text.ToString();
        }
    }
}
