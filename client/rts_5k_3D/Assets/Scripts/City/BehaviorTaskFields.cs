using System;
using System.IO;
using System.Reflection;
using Opsive.GraphDesigner.Runtime.Variables;

public static class BehaviorTaskFields
{
    public static FieldInfo Find(object target, string name)
    {
        for (Type type = target.GetType(); type != null; type = type.BaseType)
        {
            FieldInfo field = type.GetField(name, BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
            if (field != null) return field;
        }
        throw new InvalidDataException($"{target.GetType().Name} has no field {name}");
    }

    public static void SetValue(object target, string name, object value)
    {
        FieldInfo field = Find(target, name);
        SharedVariable variable = (SharedVariable)Activator.CreateInstance(field.FieldType);
        variable.SetValue(value);
        field.SetValue(target, variable);
    }

    public static void SetRange(object target, string name, float min, float max)
    {
        FieldInfo field = Find(target, name);
        Type rangeType = field.FieldType.GetGenericArguments()[0];
        object range = Activator.CreateInstance(rangeType, min, max);
        SharedVariable variable = (SharedVariable)Activator.CreateInstance(field.FieldType);
        variable.SetValue(range);
        field.SetValue(target, variable);
    }

    public static void SetVariable(object target, string name, SharedVariable variable)
    {
        Find(target, name).SetValue(target, variable);
    }
}
